package auth

import (
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2/humatest"
	"github.com/google/go-cmp/cmp"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestAppleRoutesDelegateToAppleSignInProtocol(t *testing.T) {
	t.Parallel()

	protocol := newAppleSignInProtocolMock(t)
	protocol.EXPECT().
		Begin(appleSignInStart{WebState: "return / dashboard", Invite: "invite-token"}).
		Return("https://appleid.example.test/auth/authorize").
		Once()
	protocol.EXPECT().
		Complete(mock.Anything, appleSignInCallback{
			Code:          "authorization-code",
			IdentityToken: "identity-token",
			State:         "apple-state",
			User:          `{"name":{"firstName":"Ada"}}`,
		}).
		Return("https://app.example.test/auth/callback?sessionToken=session-token").
		Once()

	_, api := humatest.New(t)
	registerRoutes(api, Handler{appleSignIn: protocol})

	startResponse := api.Get("/v1/auth/apple/start?web_state=" + url.QueryEscape("return / dashboard") + "&invite=invite-token")
	require.Equal(t, http.StatusFound, startResponse.Code)
	require.Equal(t, "https://appleid.example.test/auth/authorize", startResponse.Header().Get("Location"))

	form := url.Values{
		"code":     {"authorization-code"},
		"state":    {"apple-state"},
		"user":     {`{"name":{"firstName":"Ada"}}`},
		"id_token": {"identity-token"},
	}
	callbackResponse := api.Post("/v1/auth/apple/callback", "application/x-www-form-urlencoded", strings.NewReader(form.Encode()))
	require.Equal(t, http.StatusSeeOther, callbackResponse.Code)
	require.Equal(t, "https://app.example.test/auth/callback?sessionToken=session-token", callbackResponse.Header().Get("Location"))
}

func TestAppleCallbackWithoutAFormBodyFailsClosed(t *testing.T) {
	t.Parallel()

	protocol := newAppleSignInProtocolMock(t)
	protocol.EXPECT().
		Complete(mock.Anything, appleSignInCallback{}).
		Return("https://app.example.test/auth/callback?error=apple_auth_failed").
		Once()

	_, api := humatest.New(t)
	registerRoutes(api, Handler{appleSignIn: protocol})

	response := api.Post("/v1/auth/apple/callback", "application/x-www-form-urlencoded", strings.NewReader("%zz"))
	require.Equal(t, http.StatusSeeOther, response.Code)
	require.Equal(t, "https://app.example.test/auth/callback?error=apple_auth_failed", response.Header().Get("Location"))
}

func TestAppleAppSignInReturnsTheSessionToken(t *testing.T) {
	t.Parallel()

	protocol := newAppleSignInProtocolMock(t)
	protocol.EXPECT().
		CompleteMobile(mock.Anything, appleMobileSignInRequest{
			IdentityToken:     "identity-token",
			AuthorizationCode: "authorization-code",
			Nonce:             "raw-nonce",
			Name:              "Ada Lovelace",
			Invite:            "invite-token",
		}).
		Return(appleSignInResult{SessionToken: "session-token"}, nil).
		Once()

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
	require.Empty(t, cmp.Diff(AppleMobileSignInResponseBody{SessionToken: "session-token"}, body))
}

func TestAppleAppSignInMapsItsFailures(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		err  error
		want sharedapi.ErrorModel
	}{
		{
			name: "invite-only server",
			err:  domainuser.ErrSignupClosed,
			want: sharedapi.ErrorModel{
				Detail: "this server is invite-only",
				Key:    sharedapi.ErrorKeySignupClosed,
				Status: http.StatusForbidden,
				Title:  "Forbidden",
			},
		},
		{
			name: "invalid subject",
			err:  domainidentity.ErrInvalidSubject,
			want: sharedapi.ErrorModel{
				Detail: "invalid apple sign-in",
				Key:    sharedapi.ErrorKeyInvalidRequest,
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
			},
		},
		{
			name: "unverifiable identity token",
			err:  applegateway.ErrInvalidSignature,
			want: sharedapi.ErrorModel{
				Detail: "invalid apple sign-in",
				Key:    sharedapi.ErrorKeyInvalidCredentials,
				Status: http.StatusUnauthorized,
				Title:  "Unauthorized",
			},
		},
		{
			name: "authorization code refused by Apple",
			err:  applegateway.ErrInvalidGrant,
			want: sharedapi.ErrorModel{
				Detail: "invalid apple sign-in",
				Key:    sharedapi.ErrorKeyInvalidCredentials,
				Status: http.StatusUnauthorized,
				Title:  "Unauthorized",
			},
		},
		{
			name: "provider failure",
			err:  applegateway.ErrProviderFailure,
			want: sharedapi.ErrorModel{
				Detail: "Internal Server Error",
				Key:    sharedapi.ErrorKeyInternalError,
				Status: http.StatusInternalServerError,
				Title:  "Internal Server Error",
			},
		},
		{
			name: "unexpected infrastructure failure",
			err:  errors.New("database unavailable"),
			want: sharedapi.ErrorModel{
				Detail: "Internal Server Error",
				Key:    sharedapi.ErrorKeyInternalError,
				Status: http.StatusInternalServerError,
				Title:  "Internal Server Error",
			},
		},
		{
			name: "authorization code for another identity",
			err:  applegateway.ErrIdentityMismatch,
			want: sharedapi.ErrorModel{
				Detail: "invalid apple sign-in",
				Key:    sharedapi.ErrorKeyInvalidCredentials,
				Status: http.StatusUnauthorized,
				Title:  "Unauthorized",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			protocol := newAppleSignInProtocolMock(t)
			protocol.EXPECT().
				CompleteMobile(mock.Anything, mock.Anything).
				Return(appleSignInResult{}, tt.err).
				Once()

			_, api := humatest.New(t)
			registerRoutes(api, Handler{appleSignIn: protocol})

			response := api.Post("/v1/auth/apple/mobile", map[string]string{
				"authorization_code": "authorization-code",
				"identity_token":     "identity-token",
				"nonce":              "raw-nonce",
			})
			require.Equal(t, tt.want.Status, response.Code)

			var body sharedapi.ErrorModel
			require.NoError(t, json.NewDecoder(response.Body).Decode(&body))
			require.Empty(t, cmp.Diff(tt.want, body))
		})
	}
}
