package signinmethod

import "errors"

var (
	ErrEmailConnectRateLimited = errors.New("email connect rate limited")
	ErrEmailConnectUnavailable = errors.New("email connect unavailable")
	ErrEmailConnectExpired     = errors.New("email connect code expired")
	ErrEmailConnectInvalidCode = errors.New("invalid email connect code")
)
