package httpapi

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/config"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestLocalAuthBypassMiddleware(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name            string
		path            string
		headers         map[string]string
		creatorErr      error
		wantCalls       int
		wantCookieToken string
		wantRequestAuth string
		wantStatus      int
		wantNextHandler bool
	}{
		{
			name:            "injects a bypass session when the request has no credentials",
			path:            "/v1/me",
			wantCalls:       1,
			wantCookieToken: "local-bypass-token",
			wantRequestAuth: "Bearer local-bypass-token",
			wantStatus:      http.StatusOK,
			wantNextHandler: true,
		},
		{
			name:            "keeps session credentials",
			path:            "/v1/me",
			headers:         map[string]string{"Authorization": "Bearer real-token"},
			wantRequestAuth: "Bearer real-token",
			wantStatus:      http.StatusOK,
			wantNextHandler: true,
		},
		{
			name:            "keeps agent access token credentials",
			path:            "/v1/me",
			headers:         map[string]string{"Authorization": "Bearer cia_real"},
			wantRequestAuth: "Bearer cia_real",
			wantStatus:      http.StatusOK,
			wantNextHandler: true,
		},
		{
			name:            "leaves routes outside v1 alone",
			path:            "/healthz",
			wantStatus:      http.StatusOK,
			wantNextHandler: true,
		},
		{
			name:            "fails when the bypass session cannot be created",
			path:            "/v1/me",
			creatorErr:      errors.New("session repository unavailable"),
			wantCalls:       1,
			wantStatus:      http.StatusInternalServerError,
			wantNextHandler: false,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			creator := NewLocalSessionCreatorMock(t)
			if tt.wantCalls > 0 {
				creator.EXPECT().CreateSession(mock.Anything).Return(authservice.LocalBypassSession{Token: "local-bypass-token"}, tt.creatorErr)
			}
			handled := false
			requestAuth := ""
			next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				handled = true
				requestAuth = r.Header.Get("Authorization")
				w.WriteHeader(http.StatusOK)
			})

			req := httptest.NewRequest(http.MethodGet, tt.path, nil)
			for key, value := range tt.headers {
				req.Header.Set(key, value)
			}
			rec := httptest.NewRecorder()

			localAuthBypassMiddleware(creator)(next).ServeHTTP(rec, req)

			require.Equal(t, tt.wantNextHandler, handled)
			require.Equal(t, tt.wantRequestAuth, requestAuth)
			require.Equal(t, tt.wantStatus, rec.Code)
			creator.AssertNumberOfCalls(t, "CreateSession", tt.wantCalls)

			wantCookieHeader := ""
			if tt.wantCookieToken != "" {
				wantCookieHeader = "Bearer " + tt.wantCookieToken
			}
			require.Equal(t, wantCookieHeader, rec.Header().Get("Authorization"))
		})
	}
}

func TestNewWithLocalAuthBypass(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000b001")
	bypassUser := domainuser.User{
		ID:              userID,
		HasIdentity:     true,
		Email:           authservice.LocalBypassEmail,
		Name:            authservice.LocalBypassName,
		DefaultCurrency: domainuser.DefaultCurrency,
		// The local person is created complete, so the bypass never shows the
		// first-run flow.
		OnboardedAt: time.Now().UTC(),
	}
	bypassSession := authservice.LocalBypassSession{
		User:    bypassUser,
		Session: domainsession.Session{UserID: userID, ExpiresAt: time.Now().Add(time.Hour)},
		Token:   "local-bypass-token",
	}

	tests := []struct {
		name              string
		localAuthBypass   bool
		wantStatus        int
		wantBody          map[string]any
		wantAuthorization string
	}{
		{
			name:              "enabled authenticates anonymous requests as the bypass user",
			localAuthBypass:   true,
			wantStatus:        http.StatusOK,
			wantAuthorization: "Bearer " + bypassSession.Token,
			wantBody: map[string]any{
				"$schema":          "https://example.com/schemas/MeResponseBody.json",
				"id":               userID.String(),
				"name":             authservice.LocalBypassName,
				"email":            authservice.LocalBypassEmail,
				"avatar_url":       "",
				"is_placeholder":   false,
				"is_deleted":       false,
				"default_currency": domainuser.DefaultCurrency,
				"needs_onboarding": false,
			},
		},
		{
			name:            "disabled rejects anonymous requests",
			localAuthBypass: false,
			wantStatus:      http.StatusUnauthorized,
			wantBody: map[string]any{
				"$schema": "https://example.com/schemas/ErrorModel.json",
				"title":   "Unauthorized",
				"status":  float64(http.StatusUnauthorized),
				"detail":  "missing credentials",
				"key":     "missing_credentials",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			authSvc := sharedapi.NewAuthServiceMock(t)
			if tt.localAuthBypass {
				authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: bypassSession.Token}).Return(authservice.AuthenticateOutput{
					User:    bypassUser,
					Session: bypassSession.Session,
				}, nil)
			}

			creator := NewLocalSessionCreatorMock(t)
			if tt.localAuthBypass {
				creator.EXPECT().CreateSession(mock.Anything).Return(bypassSession, nil)
			}

			handler := New(
				config.Config{LocalAuthBypass: tt.localAuthBypass},
				Dependencies{AuthService: authSvc, LocalSession: creator},
			)

			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/v1/me", nil))

			require.Equal(t, tt.wantStatus, rec.Code)

			var body map[string]any
			require.NoError(t, json.NewDecoder(rec.Body).Decode(&body))
			require.Empty(t, cmp.Diff(tt.wantBody, body))
			require.Equal(t, tt.wantAuthorization, rec.Header().Get("Authorization"))
		})
	}
}

func TestAgentTokensAreRefusedOnSessionOnlyRoutes(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000b002")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: domainoauth.AccessTokenPrefix + "unit"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: userID},
		Grant: domainoauth.Grant{
			ID:     uuid.MustParse("0195df03-b401-7000-8000-00000000b003"),
			UserID: userID,
			Scopes: domainoauth.AllScopes(),
		},
	}, nil)

	handler := New(config.Config{}, Dependencies{AuthService: authSvc})

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/v1/oauth/connections", nil)
	req.Header.Set("Authorization", "Bearer "+domainoauth.AccessTokenPrefix+"unit")
	handler.ServeHTTP(rec, req)

	require.Equal(t, http.StatusForbidden, rec.Code)
	var body map[string]any
	require.NoError(t, json.NewDecoder(rec.Body).Decode(&body))
	require.Equal(t, "session_required", body["key"])
}
