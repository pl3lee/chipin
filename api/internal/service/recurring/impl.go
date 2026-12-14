package recurring

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
)

// Interval is how often the runner looks for due schedules.
const Interval = 15 * time.Minute

// maxPerRun caps one catch-up pass so a very old schedule cannot loop forever.
const maxPerRun = 1000

type RecurringServiceImpl struct {
	schedules ScheduleRepository
}

func NewRecurringService(schedules ScheduleRepository) *RecurringServiceImpl {
	return &RecurringServiceImpl{schedules: schedules}
}

// RunDue creates every due instance, oldest first, until no schedule is due or
// the per-run cap is reached.
func (s *RecurringServiceImpl) RunDue(ctx context.Context, now time.Time) (int, error) {
	created := 0
	for created < maxPerRun {
		claimed, err := s.schedules.ProcessNextDue(ctx, now)
		if err != nil {
			return created, fmt.Errorf("run due recurring schedule: %w", err)
		}
		if !claimed {
			break
		}
		created++
	}

	return created, nil
}

// Run processes due schedules once at start and then every Interval until the
// context is cancelled.
func (s *RecurringServiceImpl) Run(ctx context.Context) {
	s.process(ctx)

	ticker := time.NewTicker(Interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.process(ctx)
		}
	}
}

func (s *RecurringServiceImpl) process(ctx context.Context) {
	created, err := s.RunDue(ctx, time.Now().UTC())
	if err != nil {
		slog.ErrorContext(ctx, "run recurring schedules", "error", err, "created", created)
		return
	}
	if created > 0 {
		slog.InfoContext(ctx, "created recurring expenses", "count", created)
	}
}

func (s *RecurringServiceImpl) ListSchedules(ctx context.Context, actorID uuid.UUID) ([]domainexpense.Schedule, error) {
	schedules, err := s.schedules.ListSchedules(ctx, actorID)
	if err != nil {
		return nil, fmt.Errorf("list recurring schedules: %w", err)
	}

	return schedules, nil
}

type StopScheduleInput struct {
	ActorID    uuid.UUID
	ScheduleID uuid.UUID
}

// StopSchedule stops the schedule the actor can see and hands the repository
// the template it belongs to, so the stop moves the template's version in the
// same transaction.
func (s *RecurringServiceImpl) StopSchedule(ctx context.Context, input StopScheduleInput) (domainexpense.Schedule, error) {
	visible, err := s.schedules.GetScheduleForActor(ctx, input.ActorID, input.ScheduleID)
	if err != nil {
		return domainexpense.Schedule{}, err
	}
	stopped, err := s.schedules.StopSchedule(ctx, domainexpense.ScheduleStop{
		ID:                input.ScheduleID,
		TemplateExpenseID: visible.Template.ID,
		ActorUserID:       input.ActorID,
		StoppedAt:         time.Now().UTC().Truncate(time.Microsecond),
	})
	if err != nil {
		return domainexpense.Schedule{}, fmt.Errorf("stop recurring schedule: %w", err)
	}

	return stopped, nil
}
