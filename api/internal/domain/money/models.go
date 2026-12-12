// Package money defines the ISO 4217 currencies and integer minor units that
// every ChipIn amount is stored in. It never uses floating point.
package money

import (
	"fmt"
	"math/big"
	"strconv"
	"strings"
)

type Currency string

func ParseCurrency(raw string) (Currency, error) {
	code := Currency(strings.ToUpper(strings.TrimSpace(raw)))
	if !code.Valid() {
		return "", fmt.Errorf("%w: %q", ErrInvalidCurrency, raw)
	}
	return code, nil
}

// Valid reports whether the code is exactly three uppercase ASCII letters,
// which is also the currency check in the database schema.
func (c Currency) Valid() bool {
	if len(c) != 3 {
		return false
	}
	for i := 0; i < len(c); i++ {
		if c[i] < 'A' || c[i] > 'Z' {
			return false
		}
	}
	return true
}

func (c Currency) String() string {
	return string(c)
}

// Exponent is the number of decimal places the currency's minor unit implies:
// 0 for JPY, 3 for KWD, BHD, JOD, OMR and TND, and 2 for every other currency.
func Exponent(currency Currency) int {
	switch currency {
	case "JPY":
		return 0
	case "KWD", "BHD", "JOD", "OMR", "TND":
		return 3
	default:
		return 2
	}
}

// ParseDecimal converts a decimal string such as "12.30" into minor units for
// the currency, accepting an optional sign and at most Exponent(currency)
// fractional digits.
func ParseDecimal(s string, currency Currency) (int64, error) {
	text := strings.TrimSpace(s)
	if text == "" {
		return 0, fmt.Errorf("%w: %q", ErrInvalidAmount, s)
	}
	negative := false
	switch text[0] {
	case '-':
		negative = true
		text = text[1:]
	case '+':
		text = text[1:]
	}
	whole, fraction, hasFraction := strings.Cut(text, ".")
	if whole == "" && fraction == "" {
		return 0, fmt.Errorf("%w: %q", ErrInvalidAmount, s)
	}
	if !digitsOnly(whole) {
		return 0, fmt.Errorf("%w: %q", ErrInvalidAmount, s)
	}
	if hasFraction && (fraction == "" || !digitsOnly(fraction)) {
		return 0, fmt.Errorf("%w: %q", ErrInvalidAmount, s)
	}
	exponent := Exponent(currency)
	if len(fraction) > exponent {
		return 0, fmt.Errorf("%w: %q has more than %d decimal places for %s", ErrTooManyDecimals, s, exponent, currency)
	}
	fraction += strings.Repeat("0", exponent-len(fraction))
	digits := whole + fraction
	if negative {
		digits = "-" + digits
	}
	amount, err := strconv.ParseInt(digits, 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%w: %q", ErrInvalidAmount, s)
	}
	return amount, nil
}

// FormatDecimal renders minor units for the currency as a decimal string such
// as "12.30", "-0.05" or "1200" for JPY.
func FormatDecimal(minor int64, currency Currency) string {
	exponent := Exponent(currency)
	negative := minor < 0
	var magnitude uint64
	if negative {
		magnitude = uint64(-(minor + 1)) + 1
	} else {
		magnitude = uint64(minor)
	}
	if exponent == 0 {
		if negative {
			return "-" + strconv.FormatUint(magnitude, 10)
		}
		return strconv.FormatUint(magnitude, 10)
	}
	scale := uint64(1)
	for range exponent {
		scale *= 10
	}
	whole := magnitude / scale
	fraction := magnitude % scale
	formatted := fmt.Sprintf("%d.%0*d", whole, exponent, fraction)
	if negative {
		return "-" + formatted
	}
	return formatted
}

// Rescale returns amountMinor written in the target currency, keeping the
// written amount exactly. It fails when the amount has more decimal places
// than the target currency allows or the result overflows.
func Rescale(amountMinor int64, from, to Currency) (int64, error) {
	diff := Exponent(to) - Exponent(from)
	if diff == 0 {
		return amountMinor, nil
	}
	scale := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(absExponentDiff(diff))), nil)
	value := new(big.Int).SetInt64(amountMinor)
	if diff > 0 {
		value.Mul(value, scale)
	} else {
		remainder := new(big.Int)
		value.QuoRem(value, scale, remainder)
		if remainder.Sign() != 0 {
			return 0, fmt.Errorf("%w: amount %s %s does not fit %s", ErrAmountDoesNotFitCurrency, FormatDecimal(amountMinor, from), from, to)
		}
	}
	if !value.IsInt64() {
		return 0, fmt.Errorf("%w: amount %s %s is too large for %s", ErrInvalidAmount, FormatDecimal(amountMinor, from), from, to)
	}

	return value.Int64(), nil
}

func absExponentDiff(diff int) int {
	if diff < 0 {
		return -diff
	}

	return diff
}

type Money struct {
	Currency    Currency
	AmountMinor int64
}

func digitsOnly(value string) bool {
	for i := 0; i < len(value); i++ {
		if value[i] < '0' || value[i] > '9' {
			return false
		}
	}
	return true
}
