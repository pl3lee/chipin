package auth_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/config"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/auth"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestAuthHTTPRoutes_TestSession(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000007001")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().CreateTestSession(mock.Anything, authservice.CreateTestSessionInput{Email: "unit@example.com", Name: "Unit User"}).Return(authservice.CreateTestSessionOutput{
		User:         domainuser.User{ID: userID, Email: "unit@example.com", Name: "Unit User"},
		SessionToken: "session-token",
	}, nil)

	handler := newAuthHTTPHandler(config.Config{AppEnv: "test", E2EAuthSecret: "unit-secret"}, authSvc)

	var body authapi.TestSessionResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/test/auth/session", map[string]string{
		"email": "unit@example.com",
		"name":  "Unit User",
	}, &body, apitest.WithHeader("X-Test-Auth-Secret", "unit-secret"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(authapi.TestSessionResponseBody{
		UserID:       userID.String(),
		Email:        "unit@example.com",
		Name:         "Unit User",
		SessionToken: "session-token",
	}, body))
	assert.Empty(t, resp.Cookies())
}

func TestAuthHTTPRoutes_Logout(t *testing.T) {
	t.Parallel()

	sessionID := uuid.MustParse("0195df03-b401-7000-8000-000000007002")
	session := domainsession.Session{ID: sessionID}
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{Session: session}, nil)
	authSvc.EXPECT().Logout(mock.Anything, authservice.LogoutInput{Session: session}).Return(authservice.LogoutOutput{Session: session}, nil)

	handler := newAuthHTTPHandler(config.Config{AppEnv: "test", E2EAuthSecret: "unit-secret"}, authSvc)

	var body authapi.LogoutResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/auth/logout", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(authapi.LogoutResponseBody{Status: "ok"}, body))
	assert.Empty(t, resp.Cookies())

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodPost, "/v1/auth/logout", nil, nil, apitest.WithHeader("X-API-Key", "unit-api-key")), http.StatusUnauthorized)
}

func TestAuthHTTPRoutes_TestSessionGuards(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	handler := newAuthHTTPHandler(config.Config{AppEnv: "development", E2EAuthSecret: "unit-secret"}, authSvc)
	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodPost, "/test/auth/session", map[string]string{"email": "unit@example.com", "name": "Unit"}, nil, apitest.WithHeader("X-Test-Auth-Secret", "unit-secret")), http.StatusNotFound)

	handler = newAuthHTTPHandler(config.Config{AppEnv: "test", E2EAuthSecret: "unit-secret"}, authSvc)
	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodPost, "/test/auth/session", map[string]string{"email": "unit@example.com", "name": "Unit"}, nil, apitest.WithHeader("X-Test-Auth-Secret", "wrong")), http.StatusUnauthorized)
}

func TestAuthHTTPRoutes_TestSessionRejectsInvalidEmail(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().CreateTestSession(mock.Anything, authservice.CreateTestSessionInput{Email: "not-an-email", Name: "Bad"}).Return(authservice.CreateTestSessionOutput{}, domainuser.ErrInvalidEmail)

	handler := newAuthHTTPHandler(config.Config{AppEnv: "test", E2EAuthSecret: "unit-secret"}, authSvc)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodPost, "/test/auth/session", map[string]string{"email": "not-an-email", "name": "Bad"}, nil, apitest.WithHeader("X-Test-Auth-Secret", "unit-secret")), http.StatusBadRequest)
}

func newAuthHTTPHandler(cfg config.Config, authSvc sharedapi.AuthService) http.Handler {
	if cfg.SessionTTL == 0 {
		cfg.SessionTTL = time.Hour
	}
	return apitest.NewHumaHandler(func(api huma.API) {
		authapi.RegisterRoutesWithConfig(api, cfg, nil, authSvc, nil)
	})
}

func TestGoogleRoutesReturnNotFoundWhenGoogleIsDisabled(t *testing.T) {
	t.Parallel()
	handler := newAuthHTTPHandler(config.Config{}, sharedapi.NewAuthServiceMock(t))
	tests := []string{"/v1/auth/google/start", "/v1/auth/google/callback"}
	for _, path := range tests {
		t.Run(path, func(t *testing.T) {
			var body struct {
				Title  string `json:"title"`
				Status int    `json:"status"`
				Detail string `json:"detail"`
				Key    string `json:"key"`
			}
			resp := apitest.DoJSON(t, handler, http.MethodGet, path, nil, &body)
			require.Equal(t, http.StatusNotFound, resp.StatusCode)
			require.Empty(t, cmp.Diff(struct {
				Title  string
				Status int
				Detail string
				Key    string
			}{"Not Found", 404, "not found", "not_found"}, struct {
				Title  string
				Status int
				Detail string
				Key    string
			}{body.Title, body.Status, body.Detail, body.Key}))
		})
	}
}
