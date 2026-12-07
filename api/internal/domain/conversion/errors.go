package conversion

import "errors"

var (
	ErrNothingToConvert   = errors.New("nothing to convert")
	ErrInvalidTarget      = errors.New("invalid conversion currency")
	ErrRoundingFailed     = errors.New("converted amounts do not add up to zero")
	ErrConversionNotFound = errors.New("currency conversion not found")
	ErrConversionDeleted  = errors.New("currency conversion is deleted")
	ErrRatesUnavailable   = errors.New("exchange rates unavailable")
	ErrInvalidScope       = errors.New("a conversion needs exactly one of a group or a person")
	ErrInvalidDate        = errors.New("invalid conversion date")
)
