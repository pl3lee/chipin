package appleidentity

import "errors"

var (
	// ErrInvalidAppleSubject refuses an identity token without a subject.
	ErrInvalidAppleSubject = errors.New("invalid apple subject")
	// ErrNotConfigured reports that this server has no Sign in with Apple
	// credentials, so the flow is off.
	ErrNotConfigured = errors.New("apple sign-in not configured")
)
