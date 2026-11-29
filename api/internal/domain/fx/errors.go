package fx

import (
	"errors"
	"fmt"

	"github.com/pl3lee/chipin/api/internal/domain/money"
)

var (
	ErrInvalidBase      = errors.New("invalid fx base currency")
	ErrInvalidDate      = errors.New("invalid fx rate date")
	ErrInvalidRate      = errors.New("invalid fx rate")
	ErrRateNotFound     = errors.New("fx rate not found")
	ErrRatesUnavailable = errors.New("fx rates unavailable")
	ErrAmountOutOfRange = errors.New("converted amount out of range")
)

// NoRateError is a currency no rate source publishes, which no retry fixes. It
// unwraps to ErrRateNotFound and carries the currency so a handler can name it
// instead of reporting a temporary outage.
type NoRateError struct {
	Currency money.Currency
}

func (e NoRateError) Error() string {
	return fmt.Sprintf("%v for %s", ErrRateNotFound, e.Currency)
}

func (e NoRateError) Unwrap() error {
	return ErrRateNotFound
}
