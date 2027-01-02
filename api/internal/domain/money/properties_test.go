package money

import (
	"strings"
	"testing"

	"pgregory.net/rapid"
)

var currencies = rapid.SampledFrom([]Currency{"JPY", "USD", "KWD"})

func TestDecimalRoundTrip(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		minor := rapid.Int64().Draw(t, "minor")
		currency := currencies.Draw(t, "currency")
		text := FormatDecimal(minor, currency)
		got, err := ParseDecimal(text, currency)
		if err != nil || got != minor {
			t.Fatalf("ParseDecimal(%q) = %d, %v, want %d", text, got, err, minor)
		}
	})
}

func TestRescaleKeepsTheWrittenAmount(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		minor := rapid.Int64().Draw(t, "minor")
		from := currencies.Draw(t, "from")
		to := currencies.Draw(t, "to")
		got, err := Rescale(minor, from, to)
		want, parseErr := ParseDecimal(trimZeros(FormatDecimal(minor, from)), to)
		if (err == nil) != (parseErr == nil) || got != want {
			t.Fatalf("Rescale(%d, %s, %s) = %d, %v, want %d, %v", minor, from, to, got, err, want, parseErr)
		}
	})
}

func trimZeros(text string) string {
	whole, fraction, ok := strings.Cut(text, ".")
	fraction = strings.TrimRight(fraction, "0")
	if !ok || fraction == "" {
		return whole
	}
	return whole + "." + fraction
}
