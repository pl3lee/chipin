package user

import "errors"

var (
	ErrInvalidGoogleSubject = errors.New("invalid google subject")
	ErrInvalidEmail         = errors.New("invalid email")
	ErrInvalidName          = errors.New("invalid name")
	ErrInvalidCurrency      = errors.New("invalid currency")
	ErrUserNotFound         = errors.New("user not found")
	ErrUserAlreadyExists    = errors.New("user already exists")

	// ErrPersonDeleted refuses to name a deleted person in a new record: they
	// keep their shared history but cannot be added to anything new.
	ErrPersonDeleted = errors.New("person deleted")

	// ErrSignupClosed refuses a sign-in that would create an account on an
	// invite-only server.
	ErrSignupClosed         = errors.New("signup closed")
	ErrInvalidSignupMode    = errors.New("invalid signup mode")
	ErrInvalidSignupAllowed = errors.New("invalid signup allowed emails entry")
)
