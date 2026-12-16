//go:build integration
// +build integration

package recurring_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

type fixture struct {
	pool       *pgxpool.Pool
	queries    *sqlc.Queries
	expenses   *expenserepo.ExpenseRepositoryImpl
	repository *recurringrepo.RecurringRepositoryImpl
	alex       domainuser.User
	sam        domainuser.User
	grandma    domainuser.User
	groupID    uuid.UUID
	now        time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activities := activityrepo.NewActivityRepository(queries, transactor)
	expenses := expenserepo.NewExpenseRepository(queries, transactor, activities, peoplerepo.NewPeopleRepository(queries, transactor), grouprepo.NewGroupRepository(queries, transactor, activities))
	repository := recurringrepo.NewRecurringRepository(queries, transactor, expenses)
	now := time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)

	alex := createUser(t, queries, "Alex Rivera", "alex@example.com", now)
	sam := createUser(t, queries, "Sam Chen", "sam@example.com", now)
	grandma := createUser(t, queries, "Grandma", "", now)

	groupID := mustV7(t)
	_, err := queries.CreateGroup(context.Background(), sqlc.CreateGroupParams{
		ID:              uuidValue(groupID),
		Name:            "Home",
		Kind:            "home",
		DefaultCurrency: "USD",
		SimplifyDebts:   true,
		InviteToken:     "invite-" + groupID.String(),
		CreatedByUserID: uuidValue(alex.ID),
		CreatedAt:       timestamp(now),
		UpdatedAt:       timestamp(now),
	})
	require.NoError(t, err)
	for _, person := range []domainuser.User{alex, sam} {
		_, err := queries.AddGroupMember(context.Background(), sqlc.AddGroupMemberParams{
			GroupID:  uuidValue(groupID),
			UserID:   uuidValue(person.ID),
			JoinedAt: timestamp(now),
		})
		require.NoError(t, err)
	}

	return &fixture{pool: pool, queries: queries, expenses: expenses, repository: repository, alex: alex, sam: sam, grandma: grandma, groupID: groupID, now: now}
}

func (f *fixture) template(t *testing.T) domainexpense.Expense {
	t.Helper()

	return domainexpense.Expense{
		ID:          mustV7(t),
		Kind:        domainexpense.KindExpense,
		GroupID:     f.groupID,
		Description: "Rent",
		Category:    domaincategory.Rent,
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  100000,
		SplitMethod: domainsplit.MethodEqual,
		Date:        time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: f.alex, PaidMinor: 100000}},
		Shares:      []domainexpense.Share{{Person: f.alex, OwedMinor: 50000}, {Person: f.sam, OwedMinor: 50000}},
		CreatedBy:   f.alex,
		UpdatedBy:   f.alex,
		CreatedAt:   f.now,
		UpdatedAt:   f.now,
	}
}

func (f *fixture) createTemplate(t *testing.T) domainexpense.Expense {
	t.Helper()

	return f.storeTemplate(t, f.template(t))
}

func (f *fixture) storeTemplate(t *testing.T, template domainexpense.Expense) domainexpense.Expense {
	t.Helper()

	activityID := mustV7(t)
	total := template.TotalMinor
	created, err := f.expenses.CreateExpense(context.Background(), template, nil, domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: f.alex.ID,
		Kind:        domainactivity.KindExpenseCreated,
		GroupID:     f.groupID,
		ExpenseID:   template.ID,
		Payload:     domainactivity.Payload{ExpenseDescription: template.Description, TotalMinor: &total, Currency: "USD"},
		Recipients:  []uuid.UUID{f.sam.ID},
		CreatedAt:   f.now,
	})
	require.NoError(t, err)

	return created
}

func (f *fixture) schedule(t *testing.T, templateID uuid.UUID, frequency string, nextDate time.Time) domainexpense.Schedule {
	t.Helper()

	row, err := f.queries.CreateRecurringSchedule(context.Background(), sqlc.CreateRecurringScheduleParams{
		ID:                uuidValue(mustV7(t)),
		TemplateExpenseID: uuidValue(templateID),
		Frequency:         frequency,
		NextDate:          nextDate,
		CreatedByUserID:   uuidValue(f.alex.ID),
		CreatedAt:         timestamp(f.now),
	})
	require.NoError(t, err)

	return domainexpense.Schedule{
		ID:              uuid.UUID(row.ID.Bytes),
		Template:        domainexpense.Expense{ID: templateID},
		Frequency:       domainexpense.Repeat(row.Frequency),
		NextDate:        row.NextDate,
		CreatedByUserID: f.alex.ID,
		CreatedAt:       f.now,
	}
}

func TestProcessNextDueCreatesInstanceAndAdvances(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	dueDate := time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC)
	schedule := f.schedule(t, template.ID, "monthly", dueDate)

	claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 2, 9, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.True(t, claimed)

	instance := findInstance(t, f.pool, template.ID, schedule.ID)
	require.Equal(t, dueDate, instance.date)
	require.Equal(t, "Rent", instance.description)
	require.Equal(t, int64(100000), instance.totalMinor)
	require.Len(t, instance.shares, 2)

	policy, err := f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(template.ID))
	require.NoError(t, err)
	require.Equal(t, time.Date(2027, time.January, 1, 0, 0, 0, 0, time.UTC), policy.NextDate)

	claimed, err = f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 2, 9, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.False(t, claimed)

	activities := readActivities(t, f.pool, instance.id)
	require.Len(t, activities, 1)
	require.Equal(t, string(domainactivity.KindExpenseCreated), activities[0].kind)
	require.Equal(t, f.alex.ID, activities[0].actorID)
}

func TestProcessNextDueSkipsBlockedDirectOccurrenceAndResumesAfterUnblock(t *testing.T) {
	t.Parallel()
	f := newFixture(t)
	ctx := context.Background()
	templateInput := f.template(t)
	templateInput.GroupID = uuid.Nil
	templateInput.Description = "Direct dinner"
	templateInput.Repeat = domainexpense.RepeatMonthly
	total := templateInput.TotalMinor
	template, err := f.expenses.CreateExpense(ctx, templateInput, nil, domainactivity.NewActivity{ID: mustV7(t), ActorUserID: f.alex.ID, Kind: domainactivity.KindExpenseCreated, ExpenseID: templateInput.ID, Payload: domainactivity.Payload{ExpenseDescription: templateInput.Description, TotalMinor: &total, Currency: "USD"}, Recipients: []uuid.UUID{f.sam.ID}, CreatedAt: f.now})
	require.NoError(t, err)
	due := time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC)
	schedule := f.schedule(t, template.ID, "monthly", due)
	err = f.queries.CreateBlock(ctx, sqlc.CreateBlockParams{BlockerID: uuidValue(f.alex.ID), BlockedID: uuidValue(f.sam.ID)})
	require.NoError(t, err)
	now := time.Date(2026, time.December, 2, 9, 0, 0, 0, time.UTC)
	claimed, err := f.repository.ProcessNextDue(ctx, now)
	require.NoError(t, err)
	require.True(t, claimed)
	var count int
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1 AND id <> $2", uuidValue(schedule.ID), uuidValue(template.ID)).Scan(&count))
	require.Zero(t, count)
	policy, err := f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(template.ID))
	require.NoError(t, err)
	require.Equal(t, time.Date(2027, time.January, 1, 0, 0, 0, 0, time.UTC), policy.NextDate)
	err = f.queries.DeleteBlock(ctx, sqlc.DeleteBlockParams{BlockerID: uuidValue(f.alex.ID), BlockedID: uuidValue(f.sam.ID)})
	require.NoError(t, err)
	claimed, err = f.repository.ProcessNextDue(ctx, time.Date(2027, time.January, 2, 9, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.True(t, claimed)
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1 AND id <> $2", uuidValue(schedule.ID), uuidValue(template.ID)).Scan(&count))
	require.Equal(t, 1, count)
}

func TestProcessNextDueCatchesUpMissedPeriods(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	policy := f.schedule(t, template.ID, "monthly", time.Date(2026, time.January, 31, 0, 0, 0, 0, time.UTC))

	for i := 0; i < 5; i++ {
		claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.May, 1, 0, 0, 0, 0, time.UTC))
		require.NoError(t, err)
		if !claimed {
			break
		}
	}
	var count int
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(policy.ID)).Scan(&count))
	require.Equal(t, 4, count)

	var nextDate time.Time
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT next_date FROM recurring_schedules WHERE id = $1", uuidValue(policy.ID)).Scan(&nextDate))
	require.Equal(t, time.Date(2026, time.May, 28, 0, 0, 0, 0, time.UTC), nextDate)
}

func TestProcessNextDueStopsScheduleWhenATemplatePersonLeft(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	schedule := f.schedule(t, template.ID, "monthly", time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC))

	removed, err := f.queries.RemoveGroupMember(ctx, sqlc.RemoveGroupMemberParams{
		RemovedAt: timestamp(f.now),
		GroupID:   uuidValue(f.groupID),
		UserID:    uuidValue(f.sam.ID),
	})
	require.NoError(t, err)
	require.Equal(t, int64(1), removed)

	claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 2, 9, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.True(t, claimed)

	var instances int
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(schedule.ID)).Scan(&instances))
	require.Zero(t, instances)

	var stoppedAt pgtype.Timestamptz
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT stopped_at FROM recurring_schedules WHERE id = $1", uuidValue(schedule.ID)).Scan(&stoppedAt))
	require.True(t, stoppedAt.Valid)

	_, err = f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(template.ID))
	require.ErrorIs(t, err, pgx.ErrNoRows)

	claimed, err = f.repository.ProcessNextDue(ctx, time.Date(2026, time.January, 2, 9, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.False(t, claimed)
}

func TestProcessNextDueStopsScheduleWhenAnItemAssigneeLeft(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.template(t)
	template.SplitMethod = domainsplit.MethodItemized
	template.TotalMinor = 1
	template.Payers = []domainexpense.Payer{{Person: f.alex, PaidMinor: 1}}
	template.Shares = []domainexpense.Share{{Person: f.alex, OwedMinor: 1}}
	template.Items = []domainexpense.Item{
		{ID: mustV7(t), Name: "Shared cent", AmountMinor: 1, People: []domainuser.User{f.alex, f.sam}},
	}
	stored := f.storeTemplate(t, template)
	schedule := f.schedule(t, stored.ID, "monthly", time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC))

	removed, err := f.queries.RemoveGroupMember(ctx, sqlc.RemoveGroupMemberParams{
		RemovedAt: timestamp(f.now),
		GroupID:   uuidValue(f.groupID),
		UserID:    uuidValue(f.sam.ID),
	})
	require.NoError(t, err)
	require.Equal(t, int64(1), removed)

	claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 2, 9, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.True(t, claimed)

	var instances int
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(schedule.ID)).Scan(&instances))
	require.Zero(t, instances)

	var stoppedAt pgtype.Timestamptz
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT stopped_at FROM recurring_schedules WHERE id = $1", uuidValue(schedule.ID)).Scan(&stoppedAt))
	require.True(t, stoppedAt.Valid)
}

func TestProcessNextDueStopsScheduleWhenATemplatePersonDeleted(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		grouped bool
	}{
		{name: "group template", grouped: true},
		{name: "direct template", grouped: false},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			f := newFixture(t)
			ctx := context.Background()
			template := f.template(t)
			if !tt.grouped {
				template.GroupID = uuid.Nil
			}
			stored := f.storeTemplate(t, template)
			schedule := f.schedule(t, stored.ID, "monthly", time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC))

			_, err := f.queries.MarkPersonDeleted(ctx, sqlc.MarkPersonDeletedParams{
				Name:            domainuser.DeletedPersonName,
				DefaultCurrency: domainuser.DefaultCurrency,
				DeletedAt:       timestamp(f.now),
				ID:              uuidValue(f.sam.ID),
			})
			require.NoError(t, err)

			claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 2, 9, 0, 0, 0, time.UTC))
			require.NoError(t, err)
			require.True(t, claimed)

			var instances int
			require.NoError(t, f.pool.QueryRow(ctx,
				"SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(schedule.ID)).Scan(&instances))
			require.Zero(t, instances)

			var stoppedAt pgtype.Timestamptz
			require.NoError(t, f.pool.QueryRow(ctx,
				"SELECT stopped_at FROM recurring_schedules WHERE id = $1", uuidValue(schedule.ID)).Scan(&stoppedAt))
			require.True(t, stoppedAt.Valid)

			claimed, err = f.repository.ProcessNextDue(ctx, time.Date(2027, time.January, 2, 9, 0, 0, 0, time.UTC))
			require.NoError(t, err)
			require.False(t, claimed)
		})
	}
}

func TestUpdateExpenseDoesNotReplayCaughtUpPeriods(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name         string
		date         time.Time
		repeat       domainexpense.Repeat
		wantNextDate time.Time
	}{
		{
			name:         "moved template date",
			date:         time.Date(2026, time.January, 2, 0, 0, 0, 0, time.UTC),
			repeat:       domainexpense.RepeatMonthly,
			wantNextDate: time.Date(2026, time.December, 2, 0, 0, 0, 0, time.UTC),
		},
		{
			name:         "changed frequency",
			date:         time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC),
			repeat:       domainexpense.RepeatWeekly,
			wantNextDate: time.Date(2026, time.November, 26, 0, 0, 0, 0, time.UTC),
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			f := newFixture(t)
			ctx := context.Background()
			template := f.template(t)
			template.Date = time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)
			created := f.storeTemplate(t, template)
			schedule := f.schedule(t, created.ID, "monthly", template.Date)

			caughtUp := time.Date(2026, time.November, 1, 9, 0, 0, 0, time.UTC)
			for {
				claimed, err := f.repository.ProcessNextDue(ctx, caughtUp)
				require.NoError(t, err)
				if !claimed {
					break
				}
			}
			require.Equal(t, 11, countInstances(t, f.pool, schedule.ID))
			require.Equal(t, 11, countInstanceDates(t, f.pool, schedule.ID))
			last := latestInstanceDate(t, f.pool, schedule.ID)
			require.Equal(t, time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), last)

			moved := created
			moved.Repeat = tt.repeat
			moved.Date = tt.date
			moved.UpdatedAt = f.now.Add(time.Hour)
			_, err := f.expenses.UpdateExpense(ctx, moved, nil, domainactivity.NewActivity{
				ID:          mustV7(t),
				ActorUserID: f.alex.ID,
				Kind:        domainactivity.KindExpenseUpdated,
				GroupID:     f.groupID,
				ExpenseID:   created.ID,
				CreatedAt:   f.now.Add(time.Hour),
			})
			require.NoError(t, err)

			policy, err := f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(created.ID))
			require.NoError(t, err)
			require.Equal(t, tt.wantNextDate, policy.NextDate)
			require.True(t, policy.NextDate.After(last))

			claimed, err := f.repository.ProcessNextDue(ctx, caughtUp)
			require.NoError(t, err)
			require.False(t, claimed)
			require.Equal(t, 11, countInstances(t, f.pool, schedule.ID))
			require.Equal(t, 11, countInstanceDates(t, f.pool, schedule.ID))
			require.Equal(t, last, latestInstanceDate(t, f.pool, schedule.ID))
		})
	}
}

func TestUpdateExpenseRescheduleWaitsForACommittedRun(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.template(t)
	template.Date = time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)
	created := f.storeTemplate(t, template)
	november := time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC)
	schedule := f.schedule(t, created.ID, "monthly", november)

	runner, err := f.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = runner.Rollback(ctx) }()
	var lockedID pgtype.UUID
	require.NoError(t, runner.QueryRow(ctx,
		"SELECT id FROM recurring_schedules WHERE id = $1 FOR UPDATE", uuidValue(schedule.ID)).Scan(&lockedID))
	_, err = runner.Exec(ctx, `
INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method,
                      extras_minor, expense_date, notes, recurring_schedule_id, created_by_user_id,
                      updated_by_user_id, created_at, updated_at)
SELECT $1, group_id, kind, description, category, currency, total_minor, split_method,
       extras_minor, $2::date, notes, $3, created_by_user_id, updated_by_user_id, $4, $4
FROM expenses
WHERE id = $5`,
		uuidValue(mustV7(t)), november, uuidValue(schedule.ID), timestamp(f.now), uuidValue(created.ID))
	require.NoError(t, err)

	moved := created
	moved.Repeat = domainexpense.RepeatMonthly
	moved.Date = time.Date(2026, time.January, 2, 0, 0, 0, 0, time.UTC)
	moved.UpdatedAt = f.now.Add(time.Hour)
	record := domainactivity.NewActivity{
		ID:          mustV7(t),
		ActorUserID: f.alex.ID,
		Kind:        domainactivity.KindExpenseUpdated,
		GroupID:     f.groupID,
		ExpenseID:   created.ID,
		CreatedAt:   f.now.Add(time.Hour),
	}

	updated := make(chan error, 1)
	go func() {
		_, updateErr := f.expenses.UpdateExpense(context.Background(), moved, nil, record)
		updated <- updateErr
	}()

	select {
	case updateErr := <-updated:
		t.Fatalf("template update finished while the run held the schedule row: %v", updateErr)
	case <-time.After(200 * time.Millisecond):
	}

	require.NoError(t, runner.Commit(ctx))

	select {
	case updateErr := <-updated:
		require.NoError(t, updateErr)
	case <-time.After(5 * time.Second):
		t.Fatal("template update did not finish after the run committed")
	}

	policy, err := f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(created.ID))
	require.NoError(t, err)
	require.True(t, policy.NextDate.After(domainexpense.RepeatMonthly.Next(november)))
	require.Equal(t, time.Date(2026, time.December, 2, 0, 0, 0, 0, time.UTC), policy.NextDate)
	require.Equal(t, 1, countInstances(t, f.pool, schedule.ID))
	require.Equal(t, 1, countInstanceDates(t, f.pool, schedule.ID))
}

func countInstances(t *testing.T, pool *pgxpool.Pool, scheduleID uuid.UUID) int {
	t.Helper()

	var count int
	require.NoError(t, pool.QueryRow(context.Background(),
		"SELECT count(*) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(scheduleID)).Scan(&count))

	return count
}

func countInstanceDates(t *testing.T, pool *pgxpool.Pool, scheduleID uuid.UUID) int {
	t.Helper()

	var count int
	require.NoError(t, pool.QueryRow(context.Background(),
		"SELECT count(DISTINCT expense_date) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(scheduleID)).Scan(&count))

	return count
}

func latestInstanceDate(t *testing.T, pool *pgxpool.Pool, scheduleID uuid.UUID) time.Time {
	t.Helper()

	var latest time.Time
	require.NoError(t, pool.QueryRow(context.Background(),
		"SELECT max(expense_date) FROM expenses WHERE recurring_schedule_id = $1", uuidValue(scheduleID)).Scan(&latest))

	return latest
}

func TestListSchedulesForActor(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	policy := f.schedule(t, template.ID, "weekly", time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC))

	schedules, err := f.repository.ListSchedules(ctx, f.sam.ID)
	require.NoError(t, err)
	require.Len(t, schedules, 1)
	require.Equal(t, policy.ID, schedules[0].ID)
	require.Equal(t, template.ID, schedules[0].Template.ID)
	require.Equal(t, "Rent", schedules[0].Template.Description)
	require.Len(t, schedules[0].Template.Shares, 2)

	none, err := f.repository.ListSchedules(ctx, f.grandma.ID)
	require.NoError(t, err)
	require.Empty(t, none)
}

func TestStopSchedule(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	policy := f.schedule(t, template.ID, "monthly", time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC))

	stopped, err := f.repository.StopSchedule(ctx, domainexpense.ScheduleStop{
		ID: policy.ID, TemplateExpenseID: template.ID, ActorUserID: f.sam.ID, StoppedAt: f.now,
	})
	require.NoError(t, err)
	require.False(t, stopped.StoppedAt.IsZero())

	_, err = f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(template.ID))
	require.ErrorIs(t, err, pgx.ErrNoRows)

	// The stop moves the template's version, even when it lands on the same
	// microsecond the template already carried.
	moved, err := f.expenses.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: template.ID, IncludeDeleted: true})
	require.NoError(t, err)
	require.True(t, moved.UpdatedAt.Equal(f.now.Add(time.Microsecond)), "%v", moved.UpdatedAt)
	require.Equal(t, f.sam.ID, moved.UpdatedBy.ID)
	require.Equal(t, domainexpense.RepeatNone, moved.Repeat)

	claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.False(t, claimed)
}

func TestStopScheduleRejectsStaleUndoAndKeepsTheScheduleStopped(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	policy := f.schedule(t, template.ID, "monthly", time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC))
	stale := template.UpdatedAt

	_, err := f.repository.StopSchedule(ctx, domainexpense.ScheduleStop{
		ID: policy.ID, TemplateExpenseID: template.ID, ActorUserID: f.sam.ID, StoppedAt: f.now,
	})
	require.NoError(t, err)

	// The Undo of an edit saved before the stop restores the old repeat choice.
	revert := template
	revert.UpdatedAt = f.now.Add(time.Hour)
	record := domainactivity.NewActivity{
		ID:          mustV7(t),
		ActorUserID: f.alex.ID,
		Kind:        domainactivity.KindExpenseUpdated,
		GroupID:     f.groupID,
		ExpenseID:   template.ID,
		Payload:     domainactivity.Payload{ExpenseDescription: revert.Description, ChangedFields: []string{"description", "repeat"}},
		CreatedAt:   f.now.Add(time.Hour),
	}
	_, err = f.expenses.UpdateExpense(ctx, revert, &stale, record)
	require.ErrorIs(t, err, domainexpense.ErrExpenseChanged)

	_, err = f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(template.ID))
	require.ErrorIs(t, err, pgx.ErrNoRows)
	claimed, err := f.repository.ProcessNextDue(ctx, time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC))
	require.NoError(t, err)
	require.False(t, claimed)

	after, err := f.expenses.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: template.ID, IncludeDeleted: true})
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatNone, after.Repeat)
	require.Equal(t, "Rent", after.Description)
}

func TestStopScheduleRollsBackForAnotherTemplatesSchedule(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.createTemplate(t)
	other := f.createTemplate(t)
	policy := f.schedule(t, template.ID, "monthly", time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC))

	_, err := f.repository.StopSchedule(ctx, domainexpense.ScheduleStop{
		ID: policy.ID, TemplateExpenseID: other.ID, ActorUserID: f.sam.ID, StoppedAt: f.now,
	})
	require.ErrorIs(t, err, domainexpense.ErrScheduleNotFound)

	_, err = f.queries.GetActiveRecurringScheduleByTemplate(ctx, uuidValue(template.ID))
	require.NoError(t, err)
	for _, id := range []uuid.UUID{template.ID, other.ID} {
		unchanged, readErr := f.expenses.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: id, IncludeDeleted: true})
		require.NoError(t, readErr)
		require.True(t, unchanged.UpdatedAt.Equal(f.now), "%v", unchanged.UpdatedAt)
	}
}

type instanceRow struct {
	id          uuid.UUID
	date        time.Time
	description string
	totalMinor  int64
	shares      []int64
}

func findInstance(t *testing.T, pool *pgxpool.Pool, templateID uuid.UUID, scheduleID uuid.UUID) instanceRow {
	t.Helper()

	var instance instanceRow
	require.NoError(t, pool.QueryRow(context.Background(),
		"SELECT id, expense_date, description, total_minor FROM expenses WHERE recurring_schedule_id = $1 AND id <> $2",
		uuidValue(scheduleID), uuidValue(templateID),
	).Scan(&instance.id, &instance.date, &instance.description, &instance.totalMinor))

	rows, err := pool.Query(context.Background(),
		"SELECT owed_minor FROM expense_shares WHERE expense_id = $1 ORDER BY user_id", uuidValue(instance.id))
	require.NoError(t, err)
	defer rows.Close()
	for rows.Next() {
		var owed int64
		require.NoError(t, rows.Scan(&owed))
		instance.shares = append(instance.shares, owed)
	}
	require.NoError(t, rows.Err())

	return instance
}

type activityRow struct {
	kind    string
	actorID uuid.UUID
}

func readActivities(t *testing.T, pool *pgxpool.Pool, expenseID uuid.UUID) []activityRow {
	t.Helper()

	rows, err := pool.Query(context.Background(),
		"SELECT kind, actor_user_id FROM activities WHERE expense_id = $1 ORDER BY created_at, id", uuidValue(expenseID))
	require.NoError(t, err)
	defer rows.Close()

	var activities []activityRow
	for rows.Next() {
		var kind string
		var actor pgtype.UUID
		require.NoError(t, rows.Scan(&kind, &actor))
		activities = append(activities, activityRow{kind: kind, actorID: uuid.UUID(actor.Bytes)})
	}
	require.NoError(t, rows.Err())

	return activities
}

func createUser(t *testing.T, queries *sqlc.Queries, name, email string, now time.Time) domainuser.User {
	t.Helper()

	id := mustV7(t)
	subject := ""
	if email != "" {
		subject = "google-" + id.String()
	}
	_, err := queries.CreateUser(context.Background(), sqlc.CreateUserParams{
		ID:              uuidValue(id),
		Email:           text(email),
		Name:            name,
		DefaultCurrency: "USD",
		CreatedAt:       timestamp(now),
		UpdatedAt:       timestamp(now),
	})
	require.NoError(t, err)

	if subject != "" {
		_, identityErr := queries.CreateSignInIdentity(context.Background(), sqlc.CreateSignInIdentityParams{
			ID:            uuidValue(mustV7(t)),
			UserID:        uuidValue(id),
			Provider:      "google",
			Subject:       subject,
			Email:         text(email),
			EmailVerified: true,
			CreatedAt:     timestamp(now),
			UpdatedAt:     timestamp(now),
		})
		require.NoError(t, identityErr)
	}

	return domainuser.User{ID: id, Email: email, HasIdentity: true, Name: name, DefaultCurrency: "USD"}
}

func mustV7(t *testing.T) uuid.UUID {
	t.Helper()

	id, err := uuid.NewV7()
	require.NoError(t, err)

	return id
}

func uuidValue(value uuid.UUID) pgtype.UUID {
	return pgtype.UUID{Bytes: value, Valid: true}
}

func text(value string) pgtype.Text {
	if value == "" {
		return pgtype.Text{}
	}

	return pgtype.Text{String: value, Valid: true}
}

func timestamp(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}
