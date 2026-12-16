package auth

import "errors"

var (
	// ErrReviewSignInInvalidCredentials is the single refusal the App Review
	// sign-in answers for a wrong email, a wrong password, a server with no
	// review person, and an address another person owns. The client cannot tell
	// those apart, and neither can someone guessing.
	ErrReviewSignInInvalidCredentials = errors.New("invalid review account credentials")

	// ErrReviewSignInRateLimited refuses every attempt until the window of
	// failed attempts ends.
	ErrReviewSignInRateLimited = errors.New("review sign-in rate limited")
)
