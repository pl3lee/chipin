package mcp

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	oauthapi "github.com/pl3lee/chipin/api/internal/api/oauth"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	mcpserver "github.com/pl3lee/chipin/api/internal/mcp"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
)

var testAccessToken = domainoauth.AccessTokenPrefix + "testtokenvalue"

func TestAuthenticate(t *testing.T) {
	t.Parallel()

	user := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-0000000d0001"), Name: "Alex Rivera", Email: "alex@example.com", DefaultCurrency: "USD"}
	grant := domainoauth.Grant{
		ID:     uuid.MustParse("0195df03-b401-7000-8000-0000000d0002"),
		UserID: user.ID,
		Scopes: domainoauth.NewScopeSet(domainoauth.ScopeRead),
	}

	t.Run("a token hands the principal and its scopes to the handler", func(t *testing.T) {
		t.Parallel()

		authService := sharedapi.NewAuthServiceMock(t)
		authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: testAccessToken}).
			Return(authservice.AuthenticateOutput{User: user, Grant: grant}, nil)
		var principal mcpserver.Principal
		handler := oauthapi.WWWAuthenticateMiddleware("https://chipin.test")(authenticate(authService, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			authenticated, err := mcpserver.PrincipalFromContext(r.Context())
			require.NoError(t, err)
			principal = authenticated
			w.WriteHeader(http.StatusNoContent)
		})))

		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/mcp", nil)
		req.Header.Set("Authorization", "Bearer "+testAccessToken)
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusNoContent, rec.Code)
		if diff := cmp.Diff(mcpserver.Principal{User: user, Scopes: domainoauth.NewScopeSet(domainoauth.ScopeRead)}, principal); diff != "" {
			t.Errorf("principal mismatch (-want +got):\n%s", diff)
		}
	})

	t.Run("a missing token is rejected with the MCP challenge", func(t *testing.T) {
		t.Parallel()

		authService := sharedapi.NewAuthServiceMock(t)
		handler := oauthapi.WWWAuthenticateMiddleware("https://chipin.test")(authenticate(authService, http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			t.Error("the handler must not run without a credential")
		})))

		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/mcp", nil))

		require.Equal(t, http.StatusUnauthorized, rec.Code)
		require.Equal(t, `Bearer resource_metadata="https://chipin.test/.well-known/oauth-protected-resource/mcp"`, rec.Header().Get("WWW-Authenticate"))
		var body sharedapi.ErrorModel
		require.NoError(t, json.NewDecoder(rec.Body).Decode(&body))
		want := sharedapi.ErrorModel{
			Status: http.StatusUnauthorized,
			Title:  "Unauthorized",
			Detail: "send an OAuth access token as Authorization: Bearer cia_...",
			Key:    sharedapi.ErrorKeyInvalidCredentials,
		}
		if diff := cmp.Diff(want, body); diff != "" {
			t.Errorf("body mismatch (-want +got):\n%s", diff)
		}
	})

	t.Run("a browser session is refused", func(t *testing.T) {
		t.Parallel()

		authService := sharedapi.NewAuthServiceMock(t)
		handler := authenticate(authService, http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			t.Error("the handler must not run with a browser session")
		}))

		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/mcp", nil)
		req.Header.Set("Authorization", "Bearer chs_session")
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusUnauthorized, rec.Code)
	})

	t.Run("a revoked token is rejected", func(t *testing.T) {
		t.Parallel()

		authService := sharedapi.NewAuthServiceMock(t)
		authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: testAccessToken}).
			Return(authservice.AuthenticateOutput{}, domainoauth.ErrInvalidToken)
		handler := authenticate(authService, http.HandlerFunc(func(http.ResponseWriter, *http.Request) {
			t.Error("the handler must not run with an invalid token")
		}))

		rec := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/mcp", nil)
		req.Header.Set("Authorization", "Bearer "+testAccessToken)
		handler.ServeHTTP(rec, req)

		require.Equal(t, http.StatusUnauthorized, rec.Code)
	})
}
