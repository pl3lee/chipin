package reminders

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	SendReminder(ctx context.Context, input peopleservice.SendReminderInput) error
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type SendReminderRequestBody struct {
	PersonID string  `json:"person_id" apicheck:"required,uuid_not_nil"`
	GroupID  *string `json:"group_id,omitempty"`
}

type SendReminderInput struct {
	Authorization string `header:"Authorization"`
	Body          SendReminderRequestBody
}

type SendReminderOutput struct {
	Body struct{}
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}

	operation := huma.Operation{
		Method:        http.MethodPost,
		Path:          "/v1/reminders",
		DefaultStatus: http.StatusNoContent,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: map[string]any{"person_id": sharedapi.ExampleUserID, "group_id": "019d37b7-0001-7aaa-8aaa-000000000020"},
	})(&operation)
	huma.Register(api, operation, h.sendReminder)
}

func (h Handler) sendReminder(ctx context.Context, input *SendReminderInput) (*SendReminderOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	personID, err := uuid.Parse(input.Body.PersonID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person_id must be a UUID")
	}
	var groupID uuid.UUID
	if input.Body.GroupID != nil && strings.TrimSpace(*input.Body.GroupID) != "" {
		parsed, parseErr := uuid.Parse(strings.TrimSpace(*input.Body.GroupID))
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group_id must be a UUID")
		}
		groupID = parsed
	}

	if sendErr := h.service.SendReminder(ctx, peopleservice.SendReminderInput{
		UserID:   authenticated.User.ID,
		PersonID: personID,
		GroupID:  groupID,
		ViaAgent: authenticated.ViaAgent(),
	}); sendErr != nil {
		return nil, mapError(ctx, sendErr)
	}

	return &SendReminderOutput{}, nil
}

func mapError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainperson.ErrCannotRemindSelf):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "you cannot remind yourself")
	case errors.Is(err, domainperson.ErrNoDebtToRemind):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "this person does not owe you")
	case errors.Is(err, domainperson.ErrFriendNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	case errors.Is(err, domainuser.ErrPersonDeleted):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "you cannot remind a deleted person")
	case errors.Is(err, domaingroup.ErrGroupNotFound),
		errors.Is(err, domaingroup.ErrNotMember):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
