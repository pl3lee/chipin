package user

import "errors"

var (
	ErrInvalidGoogleSubject = errors.New("invalid google subject")
	ErrInvalidEmail         = errors.New("invalid email")
	ErrInvalidName          = errors.New("invalid name")
	ErrInvalidCurrency      = errors.New("invalid currency")
	ErrUserNotFound         = errors.New("user not found")
	ErrUserAlreadyExists    = errors.New("user already exists")

	// ErrSignupClosed refuses a sign-in that would create an account on an
	// invite-only server.
	ErrSignupClosed         = errors.New("signup closed")
	ErrInvalidSignupMode    = errors.New("invalid signup mode")
	ErrInvalidSignupAllowed = errors.New("invalid signup allowed emails entry")
)
