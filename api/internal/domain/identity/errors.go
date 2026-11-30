package identity

import "errors"

var (
	// ErrInvalidSubject is a provider subject this server cannot store.
	ErrInvalidSubject = errors.New("invalid sign-in subject")
	// ErrPersonDeleted is a stored identity whose person deleted their account.
	// The identity rows go with the person, so this is a guard against a stale
	// row letting a deleted person sign back in.
	ErrPersonDeleted = errors.New("sign-in person is deleted")
)
