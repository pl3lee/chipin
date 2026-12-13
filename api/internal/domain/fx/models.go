// Package fx converts money between currencies with exact decimal exchange
// rates. Rates arrive as decimal strings and are held as rationals, never as
// floating point, so conversions stay exact until the final rounding.
package fx

import (
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/pl3lee/chipin/api/internal/domain/money"
)

// RateDateLayout is the wire format of the quote date, matching the provider.
const RateDateLayout = "2006-01-02"

// Rates is one base currency's conversion table for one quote date. Quotes
// holds exact decimal rates from Base to the map key, as the provider gave
// them. Partial reports a rate source that could not be reached, so a currency
// missing from Quotes may still be one that source publishes.
type Rates struct {
	Base   money.Currency
	Date   string
	Quotes map[money.Currency]string
	// QuoteDates holds each quote's table date; a quote may lack one.
	QuoteDates map[money.Currency]string
	Partial    bool
}

// NewRates validates a base currency, dates and decimal quotes, stamping each quote with the table date.
func NewRates(base money.Currency, date string, quotes map[money.Currency]string) (Rates, error) {
	if !base.Valid() {
		return Rates{}, fmt.Errorf("%w: %q", ErrInvalidBase, base)
	}
	if _, err := time.Parse(RateDateLayout, date); err != nil {
		return Rates{}, fmt.Errorf("%w: %q", ErrInvalidDate, date)
	}
	validated := make(map[money.Currency]string, len(quotes))
	quoteDates := make(map[money.Currency]string, len(quotes))
	for currency, quote := range quotes {
		if !currency.Valid() {
			return Rates{}, fmt.Errorf("%w: %q", ErrInvalidRate, currency)
		}
		rate, err := ParseRate(quote)
		if err != nil {
			return Rates{}, fmt.Errorf("%s: %w", currency, err)
		}
		if rate.Sign() <= 0 {
			return Rates{}, fmt.Errorf("%w: %s %q", ErrInvalidRate, currency, quote)
		}
		validated[currency] = quote
		quoteDates[currency] = date
	}
	return Rates{Base: base, Date: date, Quotes: validated, QuoteDates: quoteDates}, nil
}

// Merged returns the table with every quote of other that r lacks, so the
// primary source's rates win and the fallback only fills what it does not
// publish. A table on another base is ignored, and the date is the later of the
// two, which is the latest table the merge uses.
func (r Rates) Merged(other Rates) Rates {
	if other.Base != r.Base {
		return r
	}
	merged := Rates{
		Base:       r.Base,
		Date:       r.Date,
		Quotes:     make(map[money.Currency]string, len(r.Quotes)+len(other.Quotes)),
		QuoteDates: make(map[money.Currency]string, len(r.Quotes)+len(other.Quotes)),
		Partial:    r.Partial || other.Partial,
	}
	for currency, quote := range r.Quotes {
		merged.Quotes[currency] = quote
		if date := r.QuoteDates[currency]; date != "" {
			merged.QuoteDates[currency] = date
		}
	}
	for currency, quote := range other.Quotes {
		if _, ok := merged.Quotes[currency]; ok {
			continue
		}
		merged.Quotes[currency] = quote
		if date := other.QuoteDates[currency]; date != "" {
			merged.QuoteDates[currency] = date
		}
	}
	if other.Date > merged.Date {
		merged.Date = other.Date
	}
	return merged
}

// Convert converts amountMinor from the table's base currency into target,
// multiplying by the exact rate and rounding half away from zero to the
// target currency's exponent.
func (r Rates) Convert(amountMinor int64, target money.Currency) (int64, error) {
	if r.Base == target {
		return amountMinor, nil
	}
	quote, ok := r.Quotes[target]
	if !ok {
		return 0, fmt.Errorf("%w: %s to %s", ErrRateNotFound, r.Base, target)
	}
	rate, err := ParseRate(quote)
	if err != nil {
		return 0, err
	}
	return Convert(amountMinor, r.Base, target, rate)
}

// Convert multiplies amountMinor by rate and rounds half away from zero to the
// target currency's exponent. The rate must be positive.
func Convert(amountMinor int64, from, to money.Currency, rate *big.Rat) (int64, error) {
	value, err := Exact(amountMinor, from, to, rate)
	if err != nil {
		return 0, err
	}
	return Round(value)
}

// Exact converts amountMinor into target minor units as an exact rational,
// without rounding.
func (r Rates) Exact(amountMinor int64, target money.Currency) (*big.Rat, error) {
	if r.Base == target {
		return new(big.Rat).SetInt64(amountMinor), nil
	}
	quote, ok := r.Quotes[target]
	if !ok {
		return nil, fmt.Errorf("%w: %s to %s", ErrRateNotFound, r.Base, target)
	}
	rate, err := ParseRate(quote)
	if err != nil {
		return nil, err
	}
	return Exact(amountMinor, r.Base, target, rate)
}

// Exact multiplies amountMinor by rate into the target currency's minor units
// as an exact rational. The rate must be positive.
func Exact(amountMinor int64, from, to money.Currency, rate *big.Rat) (*big.Rat, error) {
	if !from.Valid() || !to.Valid() {
		return nil, fmt.Errorf("%w: %q to %q", money.ErrInvalidCurrency, from, to)
	}
	if rate == nil || rate.Sign() <= 0 {
		return nil, fmt.Errorf("%w: rate must be positive", ErrInvalidRate)
	}
	value := new(big.Rat).SetInt64(amountMinor)
	if from == to {
		return value, nil
	}
	value.Mul(value, rate)
	shift := money.Exponent(to) - money.Exponent(from)
	if shift > 0 {
		value.Mul(value, new(big.Rat).SetInt(pow10(shift)))
	}
	if shift < 0 {
		value.Quo(value, new(big.Rat).SetInt(pow10(-shift)))
	}
	return value, nil
}

// Round rounds an exact minor-unit value half away from zero.
func Round(value *big.Rat) (int64, error) {
	return roundHalfAwayFromZero(value)
}

// ParseRate parses a non-negative decimal rate such as "0.9213" exactly.
func ParseRate(text string) (*big.Rat, error) {
	trimmed := strings.TrimSpace(text)
	if trimmed == "" {
		return nil, fmt.Errorf("%w: empty rate", ErrInvalidRate)
	}
	digits := trimmed
	if digits[0] == '+' || digits[0] == '-' {
		digits = digits[1:]
	}
	whole, fraction, hasFraction := strings.Cut(digits, ".")
	if whole == "" && fraction == "" {
		return nil, fmt.Errorf("%w: %q", ErrInvalidRate, text)
	}
	if !isDigits(whole) {
		return nil, fmt.Errorf("%w: %q", ErrInvalidRate, text)
	}
	if hasFraction && (fraction == "" || !isDigits(fraction)) {
		return nil, fmt.Errorf("%w: %q", ErrInvalidRate, text)
	}
	rate, ok := new(big.Rat).SetString(trimmed)
	if !ok {
		return nil, fmt.Errorf("%w: %q", ErrInvalidRate, text)
	}
	return rate, nil
}

func roundHalfAwayFromZero(value *big.Rat) (int64, error) {
	numerator := new(big.Int).Set(value.Num())
	denominator := value.Denom()
	doubled := new(big.Int).Lsh(numerator, 1)
	if numerator.Sign() < 0 {
		doubled.Sub(doubled, denominator)
	} else {
		doubled.Add(doubled, denominator)
	}
	rounded := new(big.Int).Quo(doubled, new(big.Int).Lsh(denominator, 1))
	if !rounded.IsInt64() {
		return 0, fmt.Errorf("%w: %s", ErrAmountOutOfRange, value.RatString())
	}
	return rounded.Int64(), nil
}

func pow10(exponent int) *big.Int {
	return new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(exponent)), nil)
}

func isDigits(value string) bool {
	for i := 0; i < len(value); i++ {
		if value[i] < '0' || value[i] > '9' {
			return false
		}
	}
	return true
}
