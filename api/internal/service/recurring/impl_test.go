package recurring_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestRunDueCreatesEveryDueInstance(t *testing.T) {
	t.Parallel()

	repository := recurringservice.NewScheduleRepositoryMock(t)
	service := recurringservice.NewRecurringService(repository)
	now := time.Date(2026, time.November, 20, 12, 0, 0, 0, time.UTC)
	repository.EXPECT().ProcessNextDue(mock.Anything, now).Return(true, nil).Times(3)
	repository.EXPECT().ProcessNextDue(mock.Anything, now).Return(false, nil).Once()

	created, err := service.RunDue(context.Background(), now)
	require.NoError(t, err)
	require.Equal(t, 3, created)
}

func TestRunDueStopsOnError(t *testing.T) {
	t.Parallel()

	repository := recurringservice.NewScheduleRepositoryMock(t)
	service := recurringservice.NewRecurringService(repository)
	now := time.Date(2026, time.November, 20, 12, 0, 0, 0, time.UTC)
	repository.EXPECT().ProcessNextDue(mock.Anything, now).Return(true, nil).Once()
	repository.EXPECT().ProcessNextDue(mock.Anything, now).Return(false, errors.New("database is down")).Once()

	created, err := service.RunDue(context.Background(), now)
	require.ErrorContains(t, err, "database is down")
	require.Equal(t, 1, created)
}

func TestRunDueCapsOnePass(t *testing.T) {
	t.Parallel()

	repository := recurringservice.NewScheduleRepositoryMock(t)
	service := recurringservice.NewRecurringService(repository)
	now := time.Date(2026, time.November, 20, 12, 0, 0, 0, time.UTC)
	repository.EXPECT().ProcessNextDue(mock.Anything, now).Return(true, nil).Times(1000)

	created, err := service.RunDue(context.Background(), now)
	require.NoError(t, err)
	require.Equal(t, 1000, created)
}

func TestListSchedules(t *testing.T) {
	t.Parallel()

	repository := recurringservice.NewScheduleRepositoryMock(t)
	service := recurringservice.NewRecurringService(repository)
	actorID := uuid.MustParse("0195df03-b401-7000-8000-000000009001")
	want := []domainexpense.Schedule{{ID: uuid.MustParse("0195df03-b401-7000-8000-000000009002"), Frequency: domainexpense.RepeatMonthly}}
	repository.EXPECT().ListSchedules(mock.Anything, actorID).Return(want, nil)

	schedules, err := service.ListSchedules(context.Background(), actorID)
	require.NoError(t, err)
	require.Equal(t, want, schedules)
}

func TestStopSchedule(t *testing.T) {
	t.Parallel()

	repository := recurringservice.NewScheduleRepositoryMock(t)
	service := recurringservice.NewRecurringService(repository)
	actorID := uuid.MustParse("0195df03-b401-7000-8000-000000009010")
	scheduleID := uuid.MustParse("0195df03-b401-7000-8000-000000009011")
	templateID := uuid.MustParse("0195df03-b401-7000-8000-000000009012")
	repository.EXPECT().GetScheduleForActor(mock.Anything, actorID, scheduleID).
		Return(domainexpense.Schedule{ID: scheduleID, Template: domainexpense.Expense{ID: templateID}}, nil)
	repository.EXPECT().StopSchedule(mock.Anything, mock.MatchedBy(func(input domainexpense.ScheduleStop) bool {
		return input.ID == scheduleID &&
			input.TemplateExpenseID == templateID &&
			input.ActorUserID == actorID &&
			!input.StoppedAt.IsZero() &&
			input.StoppedAt.Equal(input.StoppedAt.Truncate(time.Microsecond))
	})).Return(domainexpense.Schedule{ID: scheduleID}, nil)

	stopped, err := service.StopSchedule(context.Background(), recurringservice.StopScheduleInput{ActorID: actorID, ScheduleID: scheduleID})
	require.NoError(t, err)
	require.Equal(t, scheduleID, stopped.ID)
}

func TestStopScheduleNotVisible(t *testing.T) {
	t.Parallel()

	repository := recurringservice.NewScheduleRepositoryMock(t)
	service := recurringservice.NewRecurringService(repository)
	actorID := uuid.MustParse("0195df03-b401-7000-8000-000000009020")
	scheduleID := uuid.MustParse("0195df03-b401-7000-8000-000000009021")
	repository.EXPECT().GetScheduleForActor(mock.Anything, actorID, scheduleID).Return(domainexpense.Schedule{}, domainexpense.ErrScheduleNotFound)

	_, err := service.StopSchedule(context.Background(), recurringservice.StopScheduleInput{ActorID: actorID, ScheduleID: scheduleID})
	require.ErrorIs(t, err, domainexpense.ErrScheduleNotFound)
}
