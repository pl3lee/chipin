package identity

import "errors"

var (
	// ErrInvalidSubject is a provider subject this server cannot store.
	ErrInvalidSubject = errors.New("invalid sign-in subject")
	ErrPersonDeleted  = errors.New("sign-in person is deleted")

	// ErrSignInMethodsNotAvailable refuses every Settings route for the App
	// Review person.
	ErrSignInMethodsNotAvailable = errors.New("sign-in methods are not available for this person")
	ErrUnknownSignInMethod       = errors.New("unknown sign-in method")

	// ErrConnectIntentNotFound is a connect intent that expired or was used.
	ErrConnectIntentNotFound = errors.New("connect intent not found")
	// ErrConnectGrantNotFound is a connect code that expired or was used.
	ErrConnectGrantNotFound = errors.New("connect grant not found")
	// ErrConnectNotYours is a connect code presented by another person. The code
	// is spent and nothing is added.
	ErrConnectNotYours = errors.New("connect grant belongs to another person")

	ErrIdentityInUse            = errors.New("sign-in identity belongs to another person")
	ErrAlreadyConnected         = errors.New("sign-in method already connected")
	ErrSignInMethodNotConnected = errors.New("sign-in method is not connected")

	// ErrLastSignInMethod refuses the disconnect that would leave a person with
	// no Google or Apple identity.
	ErrLastSignInMethod = errors.New("this is the last sign-in method")
)
