package push

import "errors"

var (
	// ErrInvalidToken is an Expo push token that is not ExponentPushToken[...]
	// or ExpoPushToken[...] of at most 200 characters.
	ErrInvalidToken = errors.New("invalid push token")
	// ErrInvalidPlatform is a platform other than ios or android.
	ErrInvalidPlatform = errors.New("invalid push platform")
	// ErrUserNotFound is a person the users table does not have.
	ErrUserNotFound = errors.New("push preferences user not found")
)
