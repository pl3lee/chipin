package expense

import (
	"time"

	"github.com/google/uuid"
)

type Schedule struct {
	ID              uuid.UUID
	Template        Expense
	Frequency       Repeat
	NextDate        time.Time
	CreatedByUserID uuid.UUID
	CreatedAt       time.Time
	StoppedAt       time.Time
}

type ScheduleInput struct {
	ID                uuid.UUID
	TemplateExpenseID uuid.UUID
	Frequency         Repeat
	NextDate          time.Time
	CreatedByUserID   uuid.UUID
	CreatedAt         time.Time
}

// NewTemplateSchedule builds the schedule for a recurring template expense:
// its first occurrence is one period after the expense date.
func NewTemplateSchedule(templateExpenseID uuid.UUID, createdByUserID uuid.UUID, repeat Repeat, expenseDate time.Time, now time.Time) (ScheduleInput, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return ScheduleInput{}, err
	}

	return ScheduleInput{
		ID:                id,
		TemplateExpenseID: templateExpenseID,
		Frequency:         repeat,
		NextDate:          repeat.Next(expenseDate),
		CreatedByUserID:   createdByUserID,
		CreatedAt:         now,
	}, nil
}

// NextUnplayedOccurrence returns the first occurrence at or after start that
// neither the latest played copy's period covers nor floor precedes. A zero
// lastPlayed means nothing has been played, and a zero floor sets no bound.
func NextUnplayedOccurrence(repeat Repeat, start time.Time, lastPlayed time.Time, floor time.Time) time.Time {
	next := time.Date(start.Year(), start.Month(), start.Day(), 0, 0, 0, 0, time.UTC)
	if !repeat.Active() {
		return next
	}
	periodEnd := time.Time{}
	if !lastPlayed.IsZero() {
		periodEnd = repeat.Next(lastPlayed)
	}
	for next.Before(periodEnd) || next.Before(floor) {
		advanced := repeat.Next(next)
		if !advanced.After(next) {
			return next
		}
		next = advanced
	}

	return next
}

type ScheduleUpdate struct {
	ID        uuid.UUID
	Frequency Repeat
}

// ScheduleStop stops one active schedule of a template expense and moves that
// template's version, so the two commit together.
type ScheduleStop struct {
	ID                uuid.UUID
	TemplateExpenseID uuid.UUID
	ActorUserID       uuid.UUID
	StoppedAt         time.Time
}

type Instance struct {
	ID                  uuid.UUID
	TemplateExpenseID   uuid.UUID
	RecurringScheduleID uuid.UUID
	ActorUserID         uuid.UUID
	Date                time.Time
	CreatedAt           time.Time
}
