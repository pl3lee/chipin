package recurring

import (
	"context"
	"errors"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type RecurringService interface {
	ListSchedules(ctx context.Context, actorID uuid.UUID) ([]domainexpense.Schedule, error)
	StopSchedule(ctx context.Context, input recurringservice.StopScheduleInput) (domainexpense.Schedule, error)
}

type Handler struct {
	authService      sharedapi.AuthService
	recurringService RecurringService
}

type ScheduleBody struct {
	ID        string                   `json:"id"`
	Frequency string                   `json:"frequency"`
	NextDate  string                   `json:"next_date"`
	Template  expensetransport.Expense `json:"template"`
}

type ListSchedulesResponseBody struct {
	Schedules []ScheduleBody `json:"schedules"`
}

type ListSchedulesInput struct {
	Authorization string `header:"Authorization"`
}

type ListSchedulesOutput struct {
	Body ListSchedulesResponseBody
}

type StopScheduleInput struct {
	Authorization string `header:"Authorization"`
	ScheduleID    string `path:"scheduleId" apicheck:"required,uuid_not_nil"`
}

type StopScheduleOutput struct{}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService, recurringService RecurringService) {
	h := Handler{authService: authService, recurringService: recurringService}
	huma.Get(api, "/v1/recurring", h.listSchedules)
	huma.Delete(api, "/v1/recurring/{scheduleId}", h.stopSchedule)
}

func (h Handler) listSchedules(ctx context.Context, input *ListSchedulesInput) (*ListSchedulesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	schedules, listErr := h.recurringService.ListSchedules(ctx, authenticated.User.ID)
	if listErr != nil {
		return nil, recurringError(ctx, listErr)
	}
	body := ListSchedulesResponseBody{Schedules: make([]ScheduleBody, 0, len(schedules))}
	for _, schedule := range schedules {
		body.Schedules = append(body.Schedules, ScheduleBody{
			ID:        schedule.ID.String(),
			Frequency: string(schedule.Frequency),
			NextDate:  schedule.NextDate.Format(time.DateOnly),
			Template:  expensetransport.NewExpense(schedule.Template),
		})
	}

	return &ListSchedulesOutput{Body: body}, nil
}

func (h Handler) stopSchedule(ctx context.Context, input *StopScheduleInput) (*StopScheduleOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	scheduleID, parseErr := uuid.Parse(input.ScheduleID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "recurring schedule not found")
	}
	if _, stopErr := h.recurringService.StopSchedule(ctx, recurringservice.StopScheduleInput{
		ActorID:    authenticated.User.ID,
		ScheduleID: scheduleID,
	}); stopErr != nil {
		return nil, recurringError(ctx, stopErr)
	}

	return &StopScheduleOutput{}, nil
}

func recurringError(ctx context.Context, err error) error {
	if errors.Is(err, domainexpense.ErrScheduleNotFound) {
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "recurring schedule not found")
	}

	return sharedapi.InternalError(ctx, err)
}
