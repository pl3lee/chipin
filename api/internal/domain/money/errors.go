package money

import "errors"

var (
	ErrInvalidCurrency          = errors.New("invalid currency")
	ErrInvalidAmount            = errors.New("invalid amount")
	ErrTooManyDecimals          = errors.New("too many decimal places for currency")
	ErrAmountDoesNotFitCurrency = errors.New("amount does not fit currency")
)
