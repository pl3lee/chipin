package recurring

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type RecurringRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
	expenses   ExpenseReader
}

func NewRecurringRepository(queries *sqlc.Queries, transactor repositorydb.Transactor, expenses ExpenseReader) *RecurringRepositoryImpl {
	return &RecurringRepositoryImpl{queries: queries, transactor: transactor, expenses: expenses}
}

// StopSchedule stops one active schedule and moves its template's version in
// the same transaction, taking the same expense-first lock an edit takes. A
// stopped schedule cannot be restarted by a revert that carries the old
// version: the template's updated_at has moved past it.
func (r *RecurringRepositoryImpl) StopSchedule(ctx context.Context, input domainexpense.ScheduleStop) (domainexpense.Schedule, error) {
	var stopped domainexpense.Schedule

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if _, lockErr := queries.LockExpenseRow(ctx, pgtypeUUID(input.TemplateExpenseID)); lockErr != nil {
			if errors.Is(lockErr, pgx.ErrNoRows) {
				return domainexpense.ErrScheduleNotFound
			}
			return lockErr
		}
		row, stopErr := queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{
			ID:        pgtypeUUID(input.ID),
			StoppedAt: pgtypeTimestamptz(input.StoppedAt),
		})
		if errors.Is(stopErr, pgx.ErrNoRows) {
			return domainexpense.ErrScheduleNotFound
		}
		if stopErr != nil {
			return stopErr
		}
		if uuidFromPgtype(row.TemplateExpenseID) != input.TemplateExpenseID {
			return domainexpense.ErrScheduleNotFound
		}
		if touchErr := queries.TouchExpense(ctx, sqlc.TouchExpenseParams{
			UpdatedByUserID: pgtypeUUID(input.ActorUserID),
			UpdatedAt:       pgtypeTimestamptz(input.StoppedAt),
			ID:              pgtypeUUID(input.TemplateExpenseID),
		}); touchErr != nil {
			return touchErr
		}
		stopped = scheduleFromRow(row)

		return nil
	})
	if txErr != nil {
		return domainexpense.Schedule{}, fmt.Errorf("stop recurring schedule: %w", txErr)
	}

	return stopped, nil
}

func (r *RecurringRepositoryImpl) ListSchedules(ctx context.Context, actorID uuid.UUID) ([]domainexpense.Schedule, error) {
	rows, err := r.queries.ListRecurringSchedulesForActor(ctx, pgtypeUUID(actorID))
	if err != nil {
		return nil, fmt.Errorf("list recurring schedules: %w", err)
	}
	schedules := make([]domainexpense.Schedule, 0, len(rows))
	templateIDs := make([]uuid.UUID, 0, len(rows))
	for _, row := range rows {
		schedules = append(schedules, scheduleFromRow(row))
		templateIDs = append(templateIDs, uuidFromPgtype(row.TemplateExpenseID))
	}
	templates, err := r.expenses.ListExpensesForActorByIDs(ctx, actorID, templateIDs)
	if err != nil {
		return nil, fmt.Errorf("list recurring templates: %w", err)
	}
	byID := make(map[uuid.UUID]domainexpense.Expense, len(templates))
	for _, template := range templates {
		byID[template.ID] = template
	}
	visible := make([]domainexpense.Schedule, 0, len(schedules))
	for _, schedule := range schedules {
		template, ok := byID[schedule.Template.ID]
		if !ok {
			continue
		}
		schedule.Template = template
		visible = append(visible, schedule)
	}

	return visible, nil
}

func (r *RecurringRepositoryImpl) GetScheduleForActor(ctx context.Context, actorID uuid.UUID, scheduleID uuid.UUID) (domainexpense.Schedule, error) {
	row, err := r.queries.GetRecurringScheduleForActor(ctx, sqlc.GetRecurringScheduleForActorParams{
		ID:          pgtypeUUID(scheduleID),
		ActorUserID: pgtypeUUID(actorID),
	})
	if errors.Is(err, pgx.ErrNoRows) {
		return domainexpense.Schedule{}, fmt.Errorf("get recurring schedule: %w", domainexpense.ErrScheduleNotFound)
	}
	if err != nil {
		return domainexpense.Schedule{}, fmt.Errorf("get recurring schedule: %w", err)
	}
	schedule := scheduleFromRow(row)
	templates, err := r.expenses.ListExpensesForActorByIDs(ctx, actorID, []uuid.UUID{schedule.Template.ID})
	if err != nil {
		return domainexpense.Schedule{}, fmt.Errorf("get recurring template: %w", err)
	}
	if len(templates) == 0 {
		return domainexpense.Schedule{}, fmt.Errorf("get recurring schedule: %w", domainexpense.ErrScheduleNotFound)
	}
	schedule.Template = templates[0]

	return schedule, nil
}

// ProcessNextDue creates at most one due instance. The due schedule is locked
// with FOR UPDATE SKIP LOCKED so two API replicas never create the same one;
// the instance, the next_date advance and the activity commit together. A
// schedule whose template names someone who left the group, or who deleted
// their account, is stopped instead.
func (r *RecurringRepositoryImpl) ProcessNextDue(ctx context.Context, now time.Time) (bool, error) {
	claimed := false

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		claimed = false
		row, err := queries.LockDueRecurringSchedule(ctx, now)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		claimed = true
		instanceID, idErr := uuid.NewV7()
		if idErr != nil {
			return idErr
		}
		_, instanceErr := r.expenses.CreateInstanceTx(ctx, queries, domainexpense.Instance{
			ID:                  instanceID,
			TemplateExpenseID:   uuidFromPgtype(row.TemplateExpenseID),
			RecurringScheduleID: uuidFromPgtype(row.ID),
			ActorUserID:         uuidFromPgtype(row.CreatedByUserID),
			Date:                row.NextDate,
			CreatedAt:           now,
		})
		if errors.Is(instanceErr, domainexpense.ErrExpenseNotFound) || errors.Is(instanceErr, domainexpense.ErrTemplateHasDepartedPerson) {
			_, stopErr := queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{
				ID:        row.ID,
				StoppedAt: pgtypeTimestamptz(now),
			})
			return stopErr
		}
		if errors.Is(instanceErr, domainexpense.ErrRecurringOccurrenceBlocked) {
			frequency := domainexpense.Repeat(row.Frequency)
			next := frequency.Next(row.NextDate)
			if !next.After(row.NextDate) {
				_, stopErr := queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{ID: row.ID, StoppedAt: pgtypeTimestamptz(now)})
				return stopErr
			}
			return queries.AdvanceRecurringSchedule(ctx, sqlc.AdvanceRecurringScheduleParams{ID: row.ID, NextDate: next})
		}
		if instanceErr != nil {
			return instanceErr
		}
		frequency := domainexpense.Repeat(row.Frequency)
		next := frequency.Next(row.NextDate)
		if !next.After(row.NextDate) {
			_, stopErr := queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{
				ID:        row.ID,
				StoppedAt: pgtypeTimestamptz(now),
			})
			return stopErr
		}

		return queries.AdvanceRecurringSchedule(ctx, sqlc.AdvanceRecurringScheduleParams{
			ID:       row.ID,
			NextDate: next,
		})
	})
	if txErr != nil {
		return false, fmt.Errorf("process due recurring schedule: %w", txErr)
	}

	return claimed, nil
}

func scheduleFromRow(row sqlc.RecurringSchedule) domainexpense.Schedule {
	return domainexpense.Schedule{
		ID:              uuidFromPgtype(row.ID),
		Template:        domainexpense.Expense{ID: uuidFromPgtype(row.TemplateExpenseID)},
		Frequency:       domainexpense.Repeat(row.Frequency),
		NextDate:        row.NextDate,
		CreatedByUserID: uuidFromPgtype(row.CreatedByUserID),
		CreatedAt:       timeFromPgtype(row.CreatedAt),
		StoppedAt:       timeFromPgtype(row.StoppedAt),
	}
}
