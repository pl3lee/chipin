package me_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

// agentAccessToken is an OAuth access token a signed-in person's agent presents.
var agentAccessToken = domainoauth.AccessTokenPrefix + "unit-token"

func newMeHandler(t *testing.T, authService sharedapi.AuthService, accountService meapi.AccountService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		meapi.RegisterRoutes(api, authService, accountService, nil)
	})
}

func TestMeRoutes_Me(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006001")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: domainuser.User{
		ID: userID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true, DefaultCurrency: "USD",
	}}, nil)

	handler := newMeHandler(t, authSvc, nil)

	var body meapi.MeResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/me", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              userID.String(),
		Name:            "Sam Chen",
		Email:           emailPtr("sam@example.com"),
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: "USD",
		NeedsOnboarding: true,
	}, body))
}

func TestMeRoutes_PlaceholderHasNoEmail(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006011")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-session"}).Return(authservice.AuthenticateOutput{
		User:    domainuser.User{ID: userID, Name: "Grandma", DefaultCurrency: "USD"},
		Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000006012"), UserID: userID},
	}, nil)

	handler := newMeHandler(t, authSvc, nil)

	var body meapi.MeResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/me", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-session"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              userID.String(),
		Name:            "Grandma",
		Email:           nil,
		AvatarURL:       "",
		IsPlaceholder:   true,
		DefaultCurrency: "USD",
		NeedsOnboarding: true,
	}, body))
}

func TestMeRoutes_AuthErrors(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "bad-token"}).Return(authservice.AuthenticateOutput{}, domainsession.ErrInvalidSession)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: domainoauth.AccessTokenPrefix + "bad"}).Return(authservice.AuthenticateOutput{}, domainoauth.ErrInvalidToken)

	handler := newMeHandler(t, authSvc, nil)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/me", nil, nil), http.StatusUnauthorized)
	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/me", nil, nil, apitest.WithHeader("Authorization", "Bearer bad-token")), http.StatusUnauthorized)
	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/me", nil, nil, apitest.WithHeader("Authorization", "Bearer "+domainoauth.AccessTokenPrefix+"bad")), http.StatusUnauthorized)
}

func TestMeRoutes_UpdateMe(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006004")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	authSvc.EXPECT().UpdateMe(mock.Anything, authservice.UpdateMeInput{
		UserID:          userID,
		Name:            stringPtr("Alex Rivera"),
		DefaultCurrency: stringPtr("EUR"),
	}).Return(authservice.UpdateMeOutput{
		User: domainuser.User{ID: userID, Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true, DefaultCurrency: "EUR"},
	}, nil)

	handler := newMeHandler(t, authSvc, nil)

	var body meapi.MeResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/me", map[string]string{
		"name":             "Alex Rivera",
		"default_currency": "EUR",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(meapi.MeResponseBody{
		ID:              userID.String(),
		Name:            "Alex Rivera",
		Email:           emailPtr("alex@example.com"),
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: "EUR",
		NeedsOnboarding: true,
	}, body))
}

func TestMeRoutes_CompleteOnboarding(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006021")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: userID, HasIdentity: true},
	}, nil)
	authSvc.EXPECT().CompleteOnboarding(mock.Anything, authservice.CompleteOnboardingInput{UserID: userID}).Return(authservice.CompleteOnboardingOutput{
		User: domainuser.User{ID: userID, HasIdentity: true},
	}, nil)

	handler := newMeHandler(t, authSvc, nil)

	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/me/onboarding/complete", nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	apitest.AssertStatus(t, resp, http.StatusNoContent)
}

func TestMeRoutes_CompleteOnboardingNeedsCredentials(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	handler := newMeHandler(t, authSvc, nil)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/me/onboarding/complete", nil, &body)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "missing credentials",
		Key:    sharedapi.ErrorKeyMissingCredentials,
	}, body))
}

func TestMeRoutes_CompleteOnboardingRejectsADeletedPerson(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006022")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: agentAccessToken}).Return(authservice.AuthenticateOutput{
		User:  domainuser.User{ID: userID, HasIdentity: true},
		Grant: domainoauth.Grant{ID: uuid.MustParse("0195df03-b401-7000-8000-000000006023"), UserID: userID, Scopes: domainoauth.AllScopes()},
	}, nil)
	authSvc.EXPECT().CompleteOnboarding(mock.Anything, authservice.CompleteOnboardingInput{UserID: userID}).Return(authservice.CompleteOnboardingOutput{}, domainuser.ErrUserNotFound)

	handler := newMeHandler(t, authSvc, nil)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/me/onboarding/complete", nil, &body, apitest.WithHeader("Authorization", "Bearer "+agentAccessToken))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid session",
		Key:    sharedapi.ErrorKeyInvalidSession,
	}, body))
}

func TestMeRoutes_UpdateMeRejectsInvalidCurrency(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		currency string
	}{
		{name: "not a currency", currency: "dollars"},
		{name: "too short", currency: "US"},
		{name: "digits", currency: "U5D"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userID := uuid.MustParse("0195df03-b401-7000-8000-000000006005")
			authSvc := sharedapi.NewAuthServiceMock(t)
			authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
			authSvc.EXPECT().UpdateMe(mock.Anything, authservice.UpdateMeInput{
				UserID:          userID,
				DefaultCurrency: stringPtr(tt.currency),
			}).Return(authservice.UpdateMeOutput{}, domainuser.ErrInvalidCurrency)
			handler := newMeHandler(t, authSvc, nil)

			var body sharedapi.ErrorModel
			resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/me", map[string]string{
				"default_currency": tt.currency,
			}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
				Detail: "default_currency must be a three-letter ISO 4217 currency code",
				Key:    sharedapi.ErrorKeyInvalidCurrency,
			}, body))
		})
	}
}

func TestMeRoutes_UpdateMeRejectsBlankName(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006006")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: domainuser.User{ID: userID}}, nil)
	authSvc.EXPECT().UpdateMe(mock.Anything, authservice.UpdateMeInput{
		UserID: userID,
		Name:   stringPtr("   "),
	}).Return(authservice.UpdateMeOutput{}, domainuser.ErrInvalidName)

	handler := newMeHandler(t, authSvc, nil)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/me", map[string]string{
		"name": "   ",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "name must be between 1 and 80 characters",
		Key:    sharedapi.ErrorKeyInvalidName,
	}, body))
}

func emailPtr(value string) *string {
	return &value
}

func stringPtr(value string) *string {
	return &value
}
