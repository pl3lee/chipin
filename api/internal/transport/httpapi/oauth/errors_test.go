package oauth

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"testing"

	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"github.com/stretchr/testify/require"
)

// clientErrors lists every error the domain defines: the OAuth endpoints answer
// each of them with a code the client can act on.
func clientErrors() []error {
	return []error{
		domainoauth.ErrClientNotFound,
		domainoauth.ErrInvalidClientMetadata,
		domainoauth.ErrInvalidClientID,
		domainoauth.ErrInvalidRedirectURI,
		domainoauth.ErrRedirectURIMismatch,
		domainoauth.ErrUnsupportedGrantType,
		domainoauth.ErrInvalidScope,
		domainoauth.ErrScopeNotAllowed,
		domainoauth.ErrInvalidTarget,
		domainoauth.ErrInvalidCodeChallenge,
		domainoauth.ErrInvalidCodeVerifier,
		domainoauth.ErrAuthorizationRequestNotFound,
		domainoauth.ErrAuthorizationRequestExpired,
		domainoauth.ErrAuthorizationRequestUsed,
		domainoauth.ErrInvalidGrant,
		domainoauth.ErrAccessDenied,
		domainoauth.ErrAuthorizationPending,
		domainoauth.ErrSlowDown,
		domainoauth.ErrExpiredToken,
		domainoauth.ErrUnsupportedResponseType,
		domainoauth.ErrInvalidToken,
		domainoauth.ErrGrantNotFound,
		domainoauth.ErrDeviceRequestNotFound,
		domainoauth.ErrDeviceRequestExpired,
		domainoauth.ErrInvalidClientDocument,
	}
}

func TestOAuthErrorWritersAnswerEveryClientErrorWithoutAServerError(t *testing.T) {
	t.Parallel()

	for _, domainErr := range clientErrors() {
		t.Run(domainErr.Error(), func(t *testing.T) {
			t.Parallel()

			// The service wraps with context, so the mapping must see through it.
			err := fmt.Errorf("start device authorization: %w", domainErr)
			request := httptest.NewRequest(http.MethodPost, "/oauth2/device_authorization", nil)

			recorder := httptest.NewRecorder()
			writeTokenError(recorder, request, err)
			require.Equal(t, http.StatusBadRequest, recorder.Code, recorder.Body.String())
			require.NotEqual(t, errorCodeServerError, decodeOAuthError(t, recorder))

			recorder = httptest.NewRecorder()
			writeRegisterError(recorder, request, err)
			require.Equal(t, http.StatusBadRequest, recorder.Code, recorder.Body.String())
			require.NotEqual(t, errorCodeServerError, decodeOAuthError(t, recorder))

			require.NotEqual(t, errorCodeServerError, authorizeErrorCode(err))
		})
	}
}

// decodeOAuthError reads the code an answer carries.
func decodeOAuthError(t *testing.T, recorder *httptest.ResponseRecorder) string {
	t.Helper()

	var body errorResponseBody
	require.NoError(t, json.NewDecoder(recorder.Body).Decode(&body))
	require.NotEmpty(t, body.Error)

	return body.Error
}

func TestOAuthErrorWritersKeepAServerFailureAServerError(t *testing.T) {
	t.Parallel()

	err := fmt.Errorf("connect to postgres: %w", errors.New("connection refused"))
	request := httptest.NewRequest(http.MethodPost, "/oauth2/token", nil)

	for name, write := range map[string]func(http.ResponseWriter, *http.Request, error){
		"token":    writeTokenError,
		"register": writeRegisterError,
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()

			recorder := httptest.NewRecorder()
			write(recorder, request, err)

			require.Equal(t, http.StatusInternalServerError, recorder.Code)
			require.Equal(t, errorCodeServerError, decodeOAuthError(t, recorder))
		})
	}
}

func TestWriteTokenErrorNamesTheGrantAClientMayNotUse(t *testing.T) {
	t.Parallel()

	recorder := httptest.NewRecorder()
	writeTokenError(recorder, httptest.NewRequest(http.MethodPost, "/oauth2/device_authorization", nil),
		fmt.Errorf("client %q: %w", "cic_x", domainoauth.ErrUnsupportedGrantType))

	require.Equal(t, http.StatusBadRequest, recorder.Code)
	require.Equal(t, errorCodeUnauthorizedClient, decodeOAuthError(t, recorder))
}
