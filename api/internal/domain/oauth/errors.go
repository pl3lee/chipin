package oauth

import "errors"

// clientError is a refusal the request caused. Every error this package defines
// is one, so the HTTP layer can answer 4xx for anything that comes out of here
// and keep 500 for a failure of its own, such as a database error.
type clientError struct{ error }

// IsClientError reports whether err is a refusal the client can act on.
func IsClientError(err error) bool {
	var target clientError

	return errors.As(err, &target)
}

var (
	ErrClientNotFound               = clientError{errors.New("oauth client not found")}
	ErrInvalidClientMetadata        = clientError{errors.New("invalid client metadata")}
	ErrInvalidClientID              = clientError{errors.New("invalid client id")}
	ErrInvalidRedirectURI           = clientError{errors.New("invalid redirect uri")}
	ErrRedirectURIMismatch          = clientError{errors.New("redirect uri does not match the client")}
	ErrUnsupportedGrantType         = clientError{errors.New("unsupported grant type")}
	ErrInvalidScope                 = clientError{errors.New("invalid scope")}
	ErrScopeNotAllowed              = clientError{errors.New("scope not allowed")}
	ErrInvalidTarget                = clientError{errors.New("invalid target")}
	ErrInvalidCodeChallenge         = clientError{errors.New("invalid code challenge")}
	ErrInvalidCodeVerifier          = clientError{errors.New("invalid code verifier")}
	ErrAuthorizationRequestNotFound = clientError{errors.New("authorization request not found")}
	ErrAuthorizationRequestExpired  = clientError{errors.New("authorization request expired")}
	ErrAuthorizationRequestUsed     = clientError{errors.New("authorization request already used")}
	ErrInvalidGrant                 = clientError{errors.New("invalid grant")}
	ErrAccessDenied                 = clientError{errors.New("access denied")}
	ErrAuthorizationPending         = clientError{errors.New("authorization pending")}
	ErrSlowDown                     = clientError{errors.New("slow down")}
	ErrExpiredToken                 = clientError{errors.New("expired token")}
	ErrUnsupportedResponseType      = clientError{errors.New("unsupported response type")}
	ErrInvalidToken                 = clientError{errors.New("invalid token")}
	ErrGrantNotFound                = clientError{errors.New("oauth grant not found")}
	ErrDeviceRequestNotFound        = clientError{errors.New("device authorization not found")}
	ErrDeviceRequestExpired         = clientError{errors.New("device authorization expired")}
	ErrInvalidClientDocument        = clientError{errors.New("invalid client metadata document")}
)
