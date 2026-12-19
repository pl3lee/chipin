package push

import (
	"context"
	"errors"
	"net/http"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	pushservice "github.com/pl3lee/chipin/api/internal/service/push"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

const (
	invalidTokenDetail    = "token must be an Expo push token (ExponentPushToken[...] or ExpoPushToken[...]) of at most 200 characters"
	invalidPlatformDetail = "platform must be ios or android"
	missingTokenDetail    = "token is required"
)

type Service interface {
	RegisterDevice(ctx context.Context, input pushservice.RegisterDeviceInput) error
	DeleteDevice(ctx context.Context, input pushservice.DeleteDeviceInput) error
	Preferences(ctx context.Context, input pushservice.PreferencesInput) (domainpush.Preferences, error)
	UpdatePreferences(ctx context.Context, input pushservice.UpdatePreferencesInput) (domainpush.Preferences, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type RegisterDeviceRequestBody struct {
	Token    string `json:"token" doc:"Expo push token, ExponentPushToken[...] or ExpoPushToken[...]"`
	Platform string `json:"platform" doc:"ios or android"`
}

type RegisterDeviceInput struct {
	Authorization string `header:"Authorization"`
	Body          RegisterDeviceRequestBody
}

type RegisterDeviceOutput struct{}

type DeleteDeviceInput struct {
	Authorization string `header:"Authorization"`
	Token         string `query:"token" doc:"The Expo push token to remove"`
}

type DeleteDeviceOutput struct{}

type NotificationPreferencesBody struct {
	Expenses bool `json:"expenses"`
	Payments bool `json:"payments"`
	Comments bool `json:"comments"`
}

type GetPreferencesInput struct {
	Authorization string `header:"Authorization"`
}

type GetPreferencesOutput struct {
	Body NotificationPreferencesBody
}

type UpdatePreferencesRequestBody struct {
	Expenses *bool `json:"expenses,omitempty"`
	Payments *bool `json:"payments,omitempty"`
	Comments *bool `json:"comments,omitempty"`
}

type UpdatePreferencesInput struct {
	Authorization string `header:"Authorization"`
	Body          UpdatePreferencesRequestBody
}

type UpdatePreferencesOutput struct {
	Body NotificationPreferencesBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}

	paymentsOff := false
	preferences := NotificationPreferencesBody{Expenses: true, Payments: true, Comments: true}

	putOperation := huma.Operation{
		Method:        http.MethodPut,
		Path:          "/v1/me/push-devices",
		DefaultStatus: http.StatusNoContent,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: RegisterDeviceRequestBody{Token: "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]", Platform: "ios"},
	})(&putOperation)
	huma.Register(api, putOperation, h.registerDevice)

	deleteOperation := huma.Operation{
		Method:        http.MethodDelete,
		Path:          "/v1/me/push-devices",
		DefaultStatus: http.StatusNoContent,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"token": "ExponentPushToken[xxxxxxxxxxxxxxxxxxxxxx]"},
	})(&deleteOperation)
	huma.Register(api, deleteOperation, h.deleteDevice)

	huma.Get(api, "/v1/me/notification-preferences", h.getPreferences, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: preferences,
	}))
	huma.Patch(api, "/v1/me/notification-preferences", h.updatePreferences, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: UpdatePreferencesRequestBody{Payments: &paymentsOff},
		Response: NotificationPreferencesBody{
			Expenses: true,
			Payments: false,
			Comments: true,
		},
	}))
}

func (h Handler) registerDevice(ctx context.Context, input *RegisterDeviceInput) (*RegisterDeviceOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	token, tokenErr := domainpush.ParseToken(input.Body.Token)
	if tokenErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, invalidTokenDetail)
	}
	platform, platformErr := domainpush.ParsePlatform(input.Body.Platform)
	if platformErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, invalidPlatformDetail)
	}

	if err := h.service.RegisterDevice(ctx, pushservice.RegisterDeviceInput{
		UserID:   authenticated.User.ID,
		Token:    token,
		Platform: platform,
	}); err != nil {
		return nil, sharedapi.InternalError(ctx, err)
	}

	return &RegisterDeviceOutput{}, nil
}

func (h Handler) deleteDevice(ctx context.Context, input *DeleteDeviceInput) (*DeleteDeviceOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	token := strings.TrimSpace(input.Token)
	if token == "" {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, missingTokenDetail)
	}

	if err := h.service.DeleteDevice(ctx, pushservice.DeleteDeviceInput{
		UserID: authenticated.User.ID,
		Token:  domainpush.Token(token),
	}); err != nil {
		return nil, sharedapi.InternalError(ctx, err)
	}

	return &DeleteDeviceOutput{}, nil
}

func (h Handler) getPreferences(ctx context.Context, input *GetPreferencesInput) (*GetPreferencesOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	preferences, err := h.service.Preferences(ctx, pushservice.PreferencesInput{UserID: authenticated.User.ID})
	if err != nil {
		return nil, mapError(ctx, err)
	}

	return &GetPreferencesOutput{Body: notificationPreferencesBody(preferences)}, nil
}

func (h Handler) updatePreferences(ctx context.Context, input *UpdatePreferencesInput) (*UpdatePreferencesOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if authErr != nil {
		return nil, authErr
	}

	preferences, err := h.service.UpdatePreferences(ctx, pushservice.UpdatePreferencesInput{
		UserID: authenticated.User.ID,
		Patch: domainpush.PreferencesPatch{
			Expenses: input.Body.Expenses,
			Payments: input.Body.Payments,
			Comments: input.Body.Comments,
		},
	})
	if err != nil {
		return nil, mapError(ctx, err)
	}

	return &UpdatePreferencesOutput{Body: notificationPreferencesBody(preferences)}, nil
}

func mapError(ctx context.Context, err error) error {
	if errors.Is(err, domainpush.ErrUserNotFound) {
		return sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidSession, "invalid session")
	}

	return sharedapi.InternalError(ctx, err)
}

func notificationPreferencesBody(preferences domainpush.Preferences) NotificationPreferencesBody {
	return NotificationPreferencesBody{
		Expenses: preferences.Expenses,
		Payments: preferences.Payments,
		Comments: preferences.Comments,
	}
}
