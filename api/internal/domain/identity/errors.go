package identity

import "errors"

var (
	// ErrInvalidSubject is a provider subject this server cannot store.
	ErrInvalidSubject = errors.New("invalid sign-in subject")
	// ErrPersonDeleted is a stored identity whose person deleted their account.
	// The identity rows go with the person, so this is a guard against a stale
	// row letting a deleted person sign back in.
	ErrPersonDeleted = errors.New("sign-in person is deleted")

	// ErrSignInMethodsNotAvailable refuses the Settings list and every change to
	// it for the App Review person: the review account exists to open the app,
	// not to manage a way in.
	ErrSignInMethodsNotAvailable = errors.New("sign-in methods are not available for this person")

	// ErrUnknownSignInMethod is a provider Settings cannot connect or
	// disconnect, such as the App Review identity or a name this server has
	// never heard of.
	ErrUnknownSignInMethod = errors.New("unknown sign-in method")

	// ErrConnectIntentNotFound is a connect flow that expired or was already
	// used. A callback that cannot find its intent connects nothing.
	ErrConnectIntentNotFound = errors.New("connect intent not found")

	// ErrIdentityInUse refuses a provider identity that already belongs to
	// another person, including a person who deleted their account.
	ErrIdentityInUse = errors.New("sign-in identity belongs to another person")

	// ErrAlreadyConnected refuses a second identity of a provider a person
	// already signs in with.
	ErrAlreadyConnected = errors.New("sign-in method already connected")

	// ErrSignInMethodNotConnected is a disconnect of a provider the person does
	// not hold.
	ErrSignInMethodNotConnected = errors.New("sign-in method is not connected")

	// ErrLastSignInMethod refuses the disconnect that would leave a person with
	// no Google or Apple identity at all.
	ErrLastSignInMethod = errors.New("this is the last sign-in method")
)
