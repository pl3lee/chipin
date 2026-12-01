package me

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	accountservice "github.com/pl3lee/chipin/api/internal/service/account"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

// deleteConfirm is the word a person types to confirm the deletion. A body that
// does not carry it cannot delete anything.
const deleteConfirm = "DELETE"

type AccountService interface {
	DeleteAccount(ctx context.Context, input accountservice.DeleteAccountInput) (accountservice.DeleteAccountOutput, error)
}

type Handler struct {
	authService    sharedapi.AuthService
	accountService AccountService
}

type MeResponseBody struct {
	ID              string  `json:"id"`
	Name            string  `json:"name"`
	Email           *string `json:"email"`
	AvatarURL       string  `json:"avatar_url"`
	IsPlaceholder   bool    `json:"is_placeholder"`
	IsDeleted       bool    `json:"is_deleted"`
	DefaultCurrency string  `json:"default_currency"`
	NeedsOnboarding bool    `json:"needs_onboarding"`
}

type UpdateMeRequestBody struct {
	Name            *string `json:"name,omitempty"`
	DefaultCurrency *string `json:"default_currency,omitempty"`
}

type MeInput struct {
	Authorization string `header:"Authorization"`
	XAPIKey       string `header:"X-API-Key"`
}

type MeOutput struct {
	Body MeResponseBody
}

type UpdateMeInput struct {
	Authorization string `header:"Authorization"`
	XAPIKey       string `header:"X-API-Key"`
	Body          UpdateMeRequestBody
}

type UpdateMeOutput struct {
	Body MeResponseBody
}

type DeleteMeRequestBody struct {
	Confirm string `json:"confirm"`
}

type DeleteMeInput struct {
	Authorization string `header:"Authorization"`
	XAPIKey       string `header:"X-API-Key"`
	Body          DeleteMeRequestBody
}

type DeleteMeOutput struct{}

type CompleteOnboardingInput struct {
	Authorization string `header:"Authorization"`
	XAPIKey       string `header:"X-API-Key"`
}

type CompleteOnboardingOutput struct{}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService, accountService AccountService) {
	h := Handler{authService: authService, accountService: accountService}
	me := map[string]any{
		"id":               sharedapi.ExampleUserID,
		"name":             "Alex Rivera",
		"email":            "alex@example.com",
		"avatar_url":       "",
		"is_placeholder":   false,
		"default_currency": "USD",
		"needs_onboarding": false,
	}
	huma.Get(api, "/v1/me", h.me, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: me,
	}))
	huma.Patch(api, "/v1/me", h.updateMe, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request:  map[string]any{"name": "Alex R.", "default_currency": "EUR"},
		Response: me,
	}))

	completeOperation := huma.Operation{
		Method:        http.MethodPost,
		Path:          "/v1/me/onboarding/complete",
		DefaultStatus: http.StatusNoContent,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{})(&completeOperation)
	huma.Register(api, completeOperation, h.completeOnboarding)

	deleteOperation := huma.Operation{
		Method:        http.MethodDelete,
		Path:          "/v1/me",
		DefaultStatus: http.StatusNoContent,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: map[string]any{"confirm": deleteConfirm},
	})(&deleteOperation)
	huma.Register(api, deleteOperation, h.deleteMe)
}

func (h Handler) me(ctx context.Context, input *MeInput) (*MeOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization, input.XAPIKey)
	if authErr != nil {
		return nil, authErr
	}

	return &MeOutput{Body: toMeResponseBody(authenticated.User)}, nil
}

func (h Handler) updateMe(ctx context.Context, input *UpdateMeInput) (*UpdateMeOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization, input.XAPIKey)
	if authErr != nil {
		return nil, authErr
	}

	result, updateErr := h.authService.UpdateMe(ctx, authservice.UpdateMeInput{
		UserID:          authenticated.User.ID,
		Name:            input.Body.Name,
		DefaultCurrency: input.Body.DefaultCurrency,
	})
	if updateErr != nil {
		switch {
		case errors.Is(updateErr, domainuser.ErrInvalidCurrency):
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, "default_currency must be three uppercase letters")
		case errors.Is(updateErr, domainuser.ErrInvalidName):
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidName, "name must be between 1 and 80 characters")
		default:
			return nil, sharedapi.InternalError(ctx, updateErr)
		}
	}

	return &UpdateMeOutput{Body: toMeResponseBody(result.User)}, nil
}

// completeOnboarding records that the person finished or skipped the first-run
// flow. The same credentials as PATCH /v1/me work, so a person driving the app
// through a key finishes it the same way, and a second call changes nothing.
func (h Handler) completeOnboarding(ctx context.Context, input *CompleteOnboardingInput) (*CompleteOnboardingOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization, input.XAPIKey)
	if authErr != nil {
		return nil, authErr
	}

	if _, err := h.authService.CompleteOnboarding(ctx, authservice.CompleteOnboardingInput{UserID: authenticated.User.ID}); err != nil {
		if errors.Is(err, domainuser.ErrUserNotFound) {
			return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidSession, "invalid session")
		}

		return nil, sharedapi.InternalError(ctx, err)
	}

	return &CompleteOnboardingOutput{}, nil
}

// deleteMe deletes the signed-in person's account. It needs a browser session:
// an API key or agent token cannot delete the account it acts for.
func (h Handler) deleteMe(ctx context.Context, input *DeleteMeInput) (*DeleteMeOutput, error) {
	authenticated, authErr := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization, input.XAPIKey)
	if authErr != nil {
		return nil, authErr
	}
	if !authenticated.SessionOnly() {
		return nil, sharedapi.Forbidden(sharedapi.ErrorKeySessionRequired, "deleting an account needs a browser session")
	}
	if input.Body.Confirm != deleteConfirm {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidConfirm, `confirm must be "DELETE"`)
	}

	if _, err := h.accountService.DeleteAccount(ctx, accountservice.DeleteAccountInput{UserID: authenticated.User.ID}); err != nil {
		if errors.Is(err, domainaccount.ErrPersonNotFound) {
			return nil, sharedapi.Unauthorized(sharedapi.ErrorKeyInvalidSession, "invalid session")
		}

		return nil, sharedapi.InternalError(ctx, err)
	}

	return &DeleteMeOutput{}, nil
}

func toMeResponseBody(user domainuser.User) MeResponseBody {
	person := sharedapi.NewPerson(user)

	return MeResponseBody{
		ID:              person.ID,
		Name:            person.Name,
		Email:           person.Email,
		AvatarURL:       person.AvatarURL,
		IsPlaceholder:   person.IsPlaceholder,
		IsDeleted:       person.IsDeleted,
		DefaultCurrency: user.NormalizedDefaultCurrency(),
		NeedsOnboarding: user.NeedsOnboarding(),
	}
}
