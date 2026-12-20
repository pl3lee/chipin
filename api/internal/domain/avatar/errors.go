package avatar

import "errors"

var (
	ErrEmpty         = errors.New("avatar file is empty")
	ErrTooLarge      = errors.New("avatar file is too large")
	ErrUnsupported   = errors.New("avatar file type is not supported")
	ErrTooManyPixels = errors.New("avatar image has too many pixels")
	ErrNotFound      = errors.New("avatar not found")
)
