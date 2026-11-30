package auth

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/stretchr/testify/require"
	"golang.org/x/oauth2"
	idtoken "google.golang.org/api/idtoken"
)

func TestGoogleOAuthProviderExchangesAndProjectsValidatedIdentity(t *testing.T) {
	t.Parallel()

	server := googleTokenServer(t, http.StatusOK, `{"access_token":"access","token_type":"Bearer","id_token":"signed-id-token"}`)
	provider := testGoogleOAuthProvider(server.URL)
	provider.validateIDToken = func(_ context.Context, rawToken, audience string) (*idtoken.Payload, error) {
		require.Equal(t, "signed-id-token", rawToken)
		require.Equal(t, "client-id", audience)
		return &idtoken.Payload{
			Subject: "google-subject",
			Claims: map[string]any{
				"email":          "person@example.com",
				"email_verified": true,
				"name":           "Person",
				"picture":        "https://images.example.test/person.png",
			},
		}, nil
	}

	identity, err := provider.ExchangeIdentity(t.Context(), "authorization-code")
	require.NoError(t, err)
	require.Equal(t, googleIdentity{
		Subject: "google-subject", Email: "person@example.com", EmailVerified: true,
		Name: "Person", AvatarURL: "https://images.example.test/person.png",
	}, identity)
}

func TestGoogleOAuthProviderProjectsEmailClaims(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name              string
		claims            map[string]any
		wantEmail         string
		wantVerified      bool
		wantAuthoritative bool
	}{
		{name: "verified consumer address", claims: map[string]any{"email": "person@example.com", "email_verified": true}, wantEmail: "person@example.com", wantVerified: true},
		{name: "verified gmail address", claims: map[string]any{"email": "person@gmail.com", "email_verified": true}, wantEmail: "person@gmail.com", wantVerified: true, wantAuthoritative: true},
		{name: "verified mixed-case gmail address", claims: map[string]any{"email": "Person@Gmail.com", "email_verified": true}, wantEmail: "Person@Gmail.com", wantVerified: true, wantAuthoritative: true},
		{name: "verified hosted domain", claims: map[string]any{"email": "person@company.com", "email_verified": true, "hd": "company.com"}, wantEmail: "person@company.com", wantVerified: true, wantAuthoritative: true},
		{name: "gmail without the verification claim", claims: map[string]any{"email": "person@gmail.com"}, wantEmail: "person@gmail.com"},
		{name: "unverified", claims: map[string]any{"email": "person@example.com", "email_verified": false}, wantEmail: "person@example.com"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			server := googleTokenServer(t, http.StatusOK, `{"access_token":"access","token_type":"Bearer","id_token":"signed-id-token"}`)
			provider := testGoogleOAuthProvider(server.URL)
			provider.validateIDToken = func(context.Context, string, string) (*idtoken.Payload, error) {
				return &idtoken.Payload{Subject: "google-subject", Claims: tt.claims}, nil
			}

			identity, err := provider.ExchangeIdentity(t.Context(), "authorization-code")
			require.NoError(t, err)
			require.Equal(t, "google-subject", identity.Subject)
			require.Equal(t, tt.wantEmail, identity.Email)
			require.Equal(t, tt.wantVerified, identity.EmailVerified)
			require.Equal(t, tt.wantAuthoritative, identity.EmailAuthoritative)
		})
	}
}

func TestGoogleOAuthProviderRejectsInvalidTokenResponses(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		body      string
		status    int
		validator func(context.Context, string, string) (*idtoken.Payload, error)
		wantError string
	}{
		{name: "exchange failure", status: http.StatusBadGateway, body: `{"error":"upstream"}`, wantError: "exchange google authorization code"},
		{name: "missing id token", status: http.StatusOK, body: `{"access_token":"access","token_type":"Bearer"}`, wantError: "missing id_token"},
		{name: "invalid id token", status: http.StatusOK, body: `{"access_token":"access","token_type":"Bearer","id_token":"invalid"}`, validator: func(context.Context, string, string) (*idtoken.Payload, error) {
			return nil, errors.New("invalid signature")
		}, wantError: "validate google id token"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			server := googleTokenServer(t, tt.status, tt.body)
			provider := testGoogleOAuthProvider(server.URL)
			if tt.validator != nil {
				provider.validateIDToken = tt.validator
			}

			_, err := provider.ExchangeIdentity(t.Context(), "authorization-code")
			require.ErrorContains(t, err, tt.wantError)
		})
	}
}

func testGoogleOAuthProvider(tokenURL string) *googleOAuthProvider {
	return &googleOAuthProvider{
		clientID: "client-id",
		oauthConfig: oauth2.Config{
			ClientID: "client-id", ClientSecret: "client-secret", RedirectURL: "https://app.example.test/callback",
			Endpoint: oauth2.Endpoint{AuthURL: "https://accounts.example.test/auth", TokenURL: tokenURL},
		},
		validateIDToken: idtoken.Validate,
	}
}

func googleTokenServer(t *testing.T, status int, body string) *httptest.Server {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(status)
		if _, err := w.Write([]byte(body)); err != nil {
			return
		}
	}))
	t.Cleanup(server.Close)
	return server
}
