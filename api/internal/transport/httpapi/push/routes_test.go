package push_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	pushservice "github.com/pl3lee/chipin/api/internal/service/push"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	pushapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/push"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	userID    = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001")
	sessionID = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000002")
	grantID   = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000003")
	token     = "ExpoPushToken[unit-token]"
)

func newPushHandler(t *testing.T, authService sharedapi.AuthService, service pushapi.Service) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		pushapi.RegisterRoutes(api, service, authService)
	})
}

func signedIn(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authService := sharedapi.NewAuthServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(sessionPrincipal(), nil)

	return authService
}

func agentOnly(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authService := sharedapi.NewAuthServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: domainoauth.AccessTokenPrefix + "agent"}).Return(agentPrincipal(), nil)

	return authService
}

func sessionPrincipal() authservice.AuthenticateOutput {
	return authservice.AuthenticateOutput{
		User:    domainuser.User{ID: userID, Name: "Sam Chen", HasIdentity: true, DefaultCurrency: "USD"},
		Session: domainsession.Session{ID: sessionID, UserID: userID},
	}
}

func agentPrincipal() authservice.AuthenticateOutput {
	return authservice.AuthenticateOutput{
		User:  domainuser.User{ID: userID, Name: "Sam Chen", HasIdentity: true, DefaultCurrency: "USD"},
		Grant: domainoauth.Grant{ID: grantID, UserID: userID},
	}
}

func agentHeader() apitest.RequestOption {
	return apitest.WithHeader("Authorization", "Bearer "+domainoauth.AccessTokenPrefix+"agent")
}

func TestPushRoutes_RegisterDevice(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		body       map[string]string
		wantStatus int
		wantError  *sharedapi.ErrorModel
	}{
		{
			name:       "a valid Expo token",
			body:       map[string]string{"token": token, "platform": "ios"},
			wantStatus: http.StatusNoContent,
		},
		{
			name:       "an Android phone",
			body:       map[string]string{"token": "ExponentPushToken[android]", "platform": "android"},
			wantStatus: http.StatusNoContent,
		},
		{
			name:       "a token that is not an Expo push token",
			body:       map[string]string{"token": "fcm-token", "platform": "ios"},
			wantStatus: http.StatusUnprocessableEntity,
			wantError: &sharedapi.ErrorModel{
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
				Detail: "token must be an Expo push token (ExponentPushToken[...] or ExpoPushToken[...]) of at most 200 characters",
				Key:    sharedapi.ErrorKeyInvalidRequest,
			},
		},
		{
			name:       "a platform that is not ios or android",
			body:       map[string]string{"token": token, "platform": "web"},
			wantStatus: http.StatusUnprocessableEntity,
			wantError: &sharedapi.ErrorModel{
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
				Detail: "platform must be ios or android",
				Key:    sharedapi.ErrorKeyInvalidRequest,
			},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			service := pushapi.NewServiceMock(t)
			if test.wantStatus == http.StatusNoContent {
				service.EXPECT().RegisterDevice(mock.Anything, pushservice.RegisterDeviceInput{
					UserID:   userID,
					Token:    domainpush.Token(test.body["token"]),
					Platform: domainpush.Platform(test.body["platform"]),
				}).Return(nil)
			}

			handler := newPushHandler(t, signedIn(t), service)

			if test.wantError == nil {
				resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/me/push-devices", test.body, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
				require.Equal(t, test.wantStatus, resp.StatusCode)
				return
			}

			var got sharedapi.ErrorModel
			resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/me/push-devices", test.body, &got, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, test.wantStatus, resp.StatusCode)
			require.Empty(t, cmp.Diff(*test.wantError, got))
		})
	}
}

func TestPushRoutes_RegisterDeviceNeedsASession(t *testing.T) {
	t.Parallel()

	handler := newPushHandler(t, agentOnly(t), pushapi.NewServiceMock(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/me/push-devices", map[string]string{"token": token, "platform": "ios"}, &body, agentHeader())
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusForbidden,
		Title:  "Forbidden",
		Detail: "this needs a browser session, not an agent token",
		Key:    sharedapi.ErrorKeySessionRequired,
	}, body))
}

func TestPushRoutes_DeleteDevice(t *testing.T) {
	t.Parallel()

	service := pushapi.NewServiceMock(t)
	service.EXPECT().DeleteDevice(mock.Anything, pushservice.DeleteDeviceInput{UserID: userID, Token: domainpush.Token(token)}).Return(nil)
	handler := newPushHandler(t, signedIn(t), service)

	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me/push-devices?token="+token, nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestPushRoutes_DeleteDeviceWithoutAToken(t *testing.T) {
	t.Parallel()

	handler := newPushHandler(t, signedIn(t), pushapi.NewServiceMock(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me/push-devices", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "token is required",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestPushRoutes_GetPreferences(t *testing.T) {
	t.Parallel()

	service := pushapi.NewServiceMock(t)
	service.EXPECT().Preferences(mock.Anything, pushservice.PreferencesInput{UserID: userID}).Return(domainpush.Preferences{Expenses: true, Payments: true}, nil)
	handler := newPushHandler(t, signedIn(t), service)

	var body pushapi.NotificationPreferencesBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/me/notification-preferences", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(pushapi.NotificationPreferencesBody{Expenses: true, Payments: true}, body))
}

func TestPushRoutes_GetPreferencesNeedsASession(t *testing.T) {
	t.Parallel()

	handler := newPushHandler(t, agentOnly(t), pushapi.NewServiceMock(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/me/notification-preferences", nil, &body, agentHeader())
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusForbidden,
		Title:  "Forbidden",
		Detail: "this needs a browser session, not an agent token",
		Key:    sharedapi.ErrorKeySessionRequired,
	}, body))
}

func TestPushRoutes_UpdatePreferences(t *testing.T) {
	t.Parallel()

	off := false
	service := pushapi.NewServiceMock(t)
	service.EXPECT().UpdatePreferences(mock.Anything, pushservice.UpdatePreferencesInput{
		UserID: userID,
		Patch:  domainpush.PreferencesPatch{Payments: &off},
	}).Return(domainpush.Preferences{Expenses: true, Comments: true}, nil)
	handler := newPushHandler(t, signedIn(t), service)

	var body pushapi.NotificationPreferencesBody
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/me/notification-preferences", map[string]bool{"payments": false}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(pushapi.NotificationPreferencesBody{Expenses: true, Comments: true}, body))
}

func TestPushRoutes_UpdatePreferencesLeavesUnsetSwitchesAlone(t *testing.T) {
	t.Parallel()

	service := pushapi.NewServiceMock(t)
	service.EXPECT().UpdatePreferences(mock.Anything, pushservice.UpdatePreferencesInput{UserID: userID}).Return(domainpush.Preferences{Expenses: true, Payments: true, Comments: true}, nil)
	handler := newPushHandler(t, signedIn(t), service)

	var body pushapi.NotificationPreferencesBody
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/me/notification-preferences", map[string]any{}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(pushapi.NotificationPreferencesBody{Expenses: true, Payments: true, Comments: true}, body))
}

func TestPushRoutes_UpdatePreferencesOfAMissingPerson(t *testing.T) {
	t.Parallel()

	service := pushapi.NewServiceMock(t)
	service.EXPECT().UpdatePreferences(mock.Anything, mock.Anything).Return(domainpush.Preferences{}, domainpush.ErrUserNotFound)
	handler := newPushHandler(t, signedIn(t), service)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/me/notification-preferences", map[string]bool{"comments": true}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid session",
		Key:    sharedapi.ErrorKeyInvalidSession,
	}, body))
}
