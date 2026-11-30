package auth

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"
	domainappleidentity "github.com/pl3lee/chipin/api/internal/domain/appleidentity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	"github.com/stretchr/testify/require"
)

type appleSignInProtocolStub struct {
	beginInput     appleSignInStart
	beginTarget    string
	completeInput  appleSignInCallback
	completeTarget string
	mobileInput    appleMobileSignInRequest
	mobileResult   appleSignInResult
	mobileErr      error
}

func (s *appleSignInProtocolStub) Begin(start appleSignInStart) string {
	s.beginInput = start
	return s.beginTarget
}

func (s *appleSignInProtocolStub) Complete(_ context.Context, callback appleSignInCallback) string {
	s.completeInput = callback
	return s.completeTarget
}

func (s *appleSignInProtocolStub) CompleteMobile(_ context.Context, request appleMobileSignInRequest) (appleSignInResult, error) {
	s.mobileInput = request
	return s.mobileResult, s.mobileErr
}

func TestAppleRoutesDelegateToAppleSignInProtocol(t *testing.T) {
	t.Parallel()

	protocol := &appleSignInProtocolStub{
		beginTarget:    "https://appleid.example.test/auth/authorize",
		completeTarget: "https://app.example.test/auth/callback?sessionToken=session-token",
	}
	_, api := humatest.New(t)
	registerRoutes(api, Handler{appleSignIn: protocol})

	startResponse := api.Get("/v1/auth/apple/start?web_state=" + url.QueryEscape("return / dashboard") + "&invite=invite-token")
	require.Equal(t, http.StatusFound, startResponse.Code)
	require.Equal(t, protocol.beginTarget, startResponse.Header().Get("Location"))
	require.Equal(t, appleSignInStart{WebState: "return / dashboard", Invite: "invite-token"}, protocol.beginInput)

	form := url.Values{
		"code":     {"authorization-code"},
		"state":    {"apple-state"},
		"user":     {`{"name":{"firstName":"Ada"}}`},
		"id_token": {"identity-token"},
	}
	callbackResponse := api.Post("/v1/auth/apple/callback", "application/x-www-form-urlencoded", strings.NewReader(form.Encode()))
	require.Equal(t, http.StatusSeeOther, callbackResponse.Code)
	require.Equal(t, protocol.completeTarget, callbackResponse.Header().Get("Location"))
	require.Equal(t, appleSignInCallback{
		State:         "apple-state",
		Code:          "authorization-code",
		IdentityToken: "identity-token",
		User:          `{"name":{"firstName":"Ada"}}`,
	}, protocol.completeInput)
}

func TestAppleCallbackWithoutAFormBodyFailsClosed(t *testing.T) {
	t.Parallel()

	protocol := &appleSignInProtocolStub{completeTarget: "https://app.example.test/auth/callback?error=apple_auth_failed"}
	_, api := humatest.New(t)
	registerRoutes(api, Handler{appleSignIn: protocol})

	response := api.Post("/v1/auth/apple/callback", "application/x-www-form-urlencoded", strings.NewReader("%zz"))
	require.Equal(t, http.StatusSeeOther, response.Code)
	require.Equal(t, protocol.completeTarget, response.Header().Get("Location"))
	require.Equal(t, appleSignInCallback{}, protocol.completeInput)
}

func TestAppleAppSignInReturnsTheSessionToken(t *testing.T) {
	t.Parallel()

	protocol := &appleSignInProtocolStub{mobileResult: appleSignInResult{SessionToken: "session-token"}}
	_, api := humatest.New(t)
	registerRoutes(api, Handler{appleSignIn: protocol})

	response := api.Post("/v1/auth/apple/mobile", map[string]string{
		"authorization_code": "authorization-code",
		"identity_token":     "identity-token",
		"invite":             "invite-token",
		"name":               "Ada Lovelace",
		"nonce":              "raw-nonce",
	})
	require.Equal(t, http.StatusOK, response.Code)

	var body AppleMobileSignInResponseBody
	require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
	require.Equal(t, AppleMobileSignInResponseBody{SessionToken: "session-token"}, body)
	require.Equal(t, appleMobileSignInRequest{
		IdentityToken:     "identity-token",
		AuthorizationCode: "authorization-code",
		Nonce:             "raw-nonce",
		Name:              "Ada Lovelace",
		Invite:            "invite-token",
	}, protocol.mobileInput)
}

func TestAppleAppSignInMapsItsFailures(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		err        error
		wantStatus int
		wantKey    string
	}{
		{name: "invite-only server", err: domainuser.ErrSignupClosed, wantStatus: http.StatusForbidden, wantKey: "signup_closed"},
		{name: "invalid subject", err: domainappleidentity.ErrInvalidAppleSubject, wantStatus: http.StatusUnprocessableEntity, wantKey: "invalid_request"},
		{name: "unverifiable identity token", err: applegateway.ErrInvalidSignature, wantStatus: http.StatusUnauthorized, wantKey: "invalid_credentials"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			protocol := &appleSignInProtocolStub{mobileErr: tt.err}
			_, api := humatest.New(t)
			registerRoutes(api, Handler{appleSignIn: protocol})

			response := api.Post("/v1/auth/apple/mobile", map[string]string{
				"authorization_code": "authorization-code",
				"identity_token":     "identity-token",
				"nonce":              "raw-nonce",
			})
			require.Equal(t, tt.wantStatus, response.Code)

			var body map[string]any
			require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
			require.Equal(t, tt.wantKey, body["key"])
		})
	}
}
