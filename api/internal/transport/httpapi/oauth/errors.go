package oauth

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"

	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"github.com/pl3lee/chipin/api/internal/errlog"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

// The RFC 6749 error vocabulary of the /oauth2 endpoints. Agents parse
// error and error_description, not this app's key field.
const (
	errorCodeInvalidRequest       = "invalid_request"
	errorCodeInvalidClient        = "invalid_client"
	errorCodeInvalidGrant         = "invalid_grant"
	errorCodeUnauthorizedClient   = "unauthorized_client"
	errorCodeUnsupportedGrantType = "unsupported_grant_type"
	errorCodeUnsupportedResponse  = "unsupported_response_type"
	errorCodeInvalidScope         = "invalid_scope"
	errorCodeInvalidTarget        = "invalid_target"
	errorCodeAccessDenied         = "access_denied"
	errorCodeServerError          = "server_error"
	errorCodeAuthorizationPending = "authorization_pending"
	errorCodeSlowDown             = "slow_down"
	errorCodeExpiredToken         = "expired_token"
	errorCodeInvalidClientMeta    = "invalid_client_metadata"
	errorCodeInvalidRedirectURI   = "invalid_redirect_uri"
)

type errorResponseBody struct {
	Error            string `json:"error"`
	ErrorDescription string `json:"error_description,omitempty"`
}

func writeJSON(w http.ResponseWriter, status int, body any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)

	if body == nil {
		return
	}
	if err := json.NewEncoder(w).Encode(body); err != nil {
		slog.ErrorContext(context.Background(), "write oauth response", "error", err.Error())
	}
}

func writeOAuthError(w http.ResponseWriter, status int, code string, description string) {
	writeJSON(w, status, errorResponseBody{Error: code, ErrorDescription: description})
}

// authorizeErrorCode maps a refused authorize request onto the code the client
// or the web page shows.
func authorizeErrorCode(err error) string {
	switch {
	case errors.Is(err, domainoauth.ErrUnsupportedResponseType):
		return errorCodeUnsupportedResponse
	case errors.Is(err, domainoauth.ErrUnsupportedGrantType):
		return errorCodeUnauthorizedClient
	case errors.Is(err, domainoauth.ErrInvalidScope), errors.Is(err, domainoauth.ErrScopeNotAllowed):
		return errorCodeInvalidScope
	case errors.Is(err, domainoauth.ErrInvalidTarget):
		return errorCodeInvalidTarget
	case domainoauth.IsClientError(err):
		return errorCodeInvalidRequest
	default:
		return errorCodeServerError
	}
}

// writeRegisterError maps a refused registration onto RFC 7591's codes. Every
// error the domain defines is the client's to fix, so only a failure of the
// server itself becomes a 500.
func writeRegisterError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, domainoauth.ErrInvalidRedirectURI):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRedirectURI, "that redirect uri is not allowed")
	case domainoauth.IsClientError(err):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidClientMeta, "invalid client metadata")
	default:
		errlog.LogInternalError(r.Context(), err)
		writeOAuthError(w, http.StatusInternalServerError, errorCodeServerError, "internal error")
	}
}

// writeTokenError maps a refused token request onto RFC 6749 and RFC 8628, and
// a refused device authorization request onto the same codes. A client the
// person cannot use is refused, never reported as a server failure.
func writeTokenError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, domainoauth.ErrDeviceRequestNotFound):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidGrant, "the device code is unknown; start again")
	case errors.Is(err, domainoauth.ErrInvalidGrant),
		errors.Is(err, domainoauth.ErrInvalidToken),
		errors.Is(err, domainoauth.ErrGrantNotFound),
		errors.Is(err, domainoauth.ErrInvalidCodeVerifier):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidGrant, "the grant is invalid, expired or already used; start again")
	case errors.Is(err, domainoauth.ErrClientNotFound),
		errors.Is(err, domainoauth.ErrInvalidClientID),
		errors.Is(err, domainoauth.ErrInvalidClientDocument):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidClient, "unknown client")
	case errors.Is(err, domainoauth.ErrUnsupportedGrantType):
		writeOAuthError(w, http.StatusBadRequest, errorCodeUnauthorizedClient, "this client may not use that grant")
	case errors.Is(err, domainoauth.ErrInvalidScope), errors.Is(err, domainoauth.ErrScopeNotAllowed):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidScope, "that scope was not approved")
	case errors.Is(err, domainoauth.ErrInvalidTarget):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidTarget, "resource must be this server")
	case errors.Is(err, domainoauth.ErrAuthorizationPending):
		writeOAuthError(w, http.StatusBadRequest, errorCodeAuthorizationPending, "the person has not approved this device yet")
	case errors.Is(err, domainoauth.ErrSlowDown):
		writeOAuthError(w, http.StatusBadRequest, errorCodeSlowDown, "polling too fast; add at least 5 seconds to your interval")
	case errors.Is(err, domainoauth.ErrAccessDenied):
		writeOAuthError(w, http.StatusBadRequest, errorCodeAccessDenied, "the person refused this request")
	case errors.Is(err, domainoauth.ErrExpiredToken), errors.Is(err, domainoauth.ErrDeviceRequestExpired):
		writeOAuthError(w, http.StatusBadRequest, errorCodeExpiredToken, "the code expired; start again")
	case domainoauth.IsClientError(err):
		writeOAuthError(w, http.StatusBadRequest, errorCodeInvalidRequest, "invalid request")
	default:
		errlog.LogInternalError(r.Context(), err)
		writeOAuthError(w, http.StatusInternalServerError, errorCodeServerError, "internal error")
	}
}

// authorizationRequestError is what the consent page can show: a request that
// was used or expired is not found, so the page cannot approve twice.
func authorizationRequestError(ctx context.Context, err error) error {
	if errors.Is(err, domainoauth.ErrAuthorizationRequestNotFound) || errors.Is(err, domainoauth.ErrAuthorizationRequestUsed) {
		return sharedapi.NotFound(sharedapi.ErrorKeyAuthorizationRequestNotFound, "this sign-in link expired or was already used")
	}

	return sharedapi.InternalError(ctx, err)
}

func deviceRequestError(ctx context.Context, err error) error {
	if errors.Is(err, domainoauth.ErrDeviceRequestNotFound) || errors.Is(err, domainoauth.ErrDeviceRequestExpired) {
		return sharedapi.NotFound(sharedapi.ErrorKeyDeviceRequestNotFound, "that code is wrong or expired")
	}

	return sharedapi.InternalError(ctx, err)
}

func disconnectError(ctx context.Context, err error) error {
	if errors.Is(err, domainoauth.ErrGrantNotFound) {
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "connection not found")
	}

	return sharedapi.InternalError(ctx, err)
}
