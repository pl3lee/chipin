package money

import (
	"errors"
	"math"
	"testing"

	"github.com/google/go-cmp/cmp"
)

func TestParseCurrency(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		input   string
		want    Currency
		wantErr error
	}{
		{name: "upper case", input: "USD", want: Currency("USD")},
		{name: "lower case", input: "eur", want: Currency("EUR")},
		{name: "whitespace", input: "  cad  ", want: Currency("CAD")},
		{name: "empty", input: "", wantErr: ErrInvalidCurrency},
		{name: "too short", input: "US", wantErr: ErrInvalidCurrency},
		{name: "too long", input: "USDD", wantErr: ErrInvalidCurrency},
		{name: "digit", input: "U5D", wantErr: ErrInvalidCurrency},
		{name: "symbol", input: "US$", wantErr: ErrInvalidCurrency},
		{name: "space inside", input: "U S", wantErr: ErrInvalidCurrency},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := ParseCurrency(test.input)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("ParseCurrency(%q) error = %v, want %v", test.input, err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseCurrency(%q) unexpected error: %v", test.input, err)
			}
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("ParseCurrency(%q) mismatch (-want +got):\n%s", test.input, diff)
			}
			if got.String() != string(test.want) {
				t.Errorf("String() = %q, want %q", got.String(), test.want)
			}
		})
	}
}

func TestCurrencyValid(t *testing.T) {
	t.Parallel()

	tests := []struct {
		currency Currency
		want     bool
	}{
		{currency: "USD", want: true},
		{currency: "JPY", want: true},
		{currency: "usd", want: false},
		{currency: "US", want: false},
		{currency: "USDD", want: false},
		{currency: "U1D", want: false},
		{currency: "", want: false},
	}
	for _, test := range tests {
		if got := test.currency.Valid(); got != test.want {
			t.Errorf("Currency(%q).Valid() = %t, want %t", test.currency, got, test.want)
		}
	}
}

func TestExponent(t *testing.T) {
	t.Parallel()

	tests := []struct {
		currency Currency
		want     int
	}{
		{currency: "JPY", want: 0},
		{currency: "KWD", want: 3},
		{currency: "BHD", want: 3},
		{currency: "JOD", want: 3},
		{currency: "OMR", want: 3},
		{currency: "TND", want: 3},
		{currency: "USD", want: 2},
		{currency: "EUR", want: 2},
		{currency: "CAD", want: 2},
		{currency: "", want: 2},
	}
	for _, test := range tests {
		if got := Exponent(test.currency); got != test.want {
			t.Errorf("Exponent(%q) = %d, want %d", test.currency, got, test.want)
		}
	}
}

func TestParseDecimal(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		input    string
		currency Currency
		want     int64
		wantErr  error
	}{
		{name: "whole", input: "12", currency: "USD", want: 1200},
		{name: "one decimal", input: "12.3", currency: "USD", want: 1230},
		{name: "two decimals", input: "12.30", currency: "USD", want: 1230},
		{name: "negative", input: "-4.5", currency: "USD", want: -450},
		{name: "explicit positive", input: "+4.50", currency: "USD", want: 450},
		{name: "padded fraction", input: "0.05", currency: "USD", want: 5},
		{name: "negative fraction", input: "-0.05", currency: "USD", want: -5},
		{name: "leading dot", input: ".5", currency: "USD", want: 50},
		{name: "whitespace", input: " 12.30 ", currency: "USD", want: 1230},
		{name: "zero decimal currency", input: "1200", currency: "JPY", want: 1200},
		{name: "three decimal currency", input: "1.234", currency: "KWD", want: 1234},
		{name: "max int", input: "92233720368547758.07", currency: "USD", want: math.MaxInt64},
		{name: "min int", input: "-92233720368547758.08", currency: "USD", want: math.MinInt64},
		{name: "too many decimals", input: "12.999", currency: "USD", wantErr: ErrTooManyDecimals},
		{name: "decimals for zero decimal currency", input: "12.5", currency: "JPY", wantErr: ErrTooManyDecimals},
		{name: "too many for three decimal currency", input: "1.2345", currency: "KWD", wantErr: ErrTooManyDecimals},
		{name: "empty", input: "", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "sign only", input: "-", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "not a number", input: "twelve", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "grouping", input: "1,234.50", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "trailing dot", input: "12.", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "two dots", input: "1.2.3", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "space inside", input: "1 2", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "overflow", input: "92233720368547758.08", currency: "USD", wantErr: ErrInvalidAmount},
		{name: "exponent notation", input: "1e3", currency: "USD", wantErr: ErrInvalidAmount},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := ParseDecimal(test.input, test.currency)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("ParseDecimal(%q, %q) error = %v, want %v", test.input, test.currency, err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseDecimal(%q, %q) unexpected error: %v", test.input, test.currency, err)
			}
			if got != test.want {
				t.Errorf("ParseDecimal(%q, %q) = %d, want %d", test.input, test.currency, got, test.want)
			}
		})
	}
}

func TestFormatDecimal(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		minor    int64
		currency Currency
		want     string
	}{
		{name: "two decimals", minor: 1230, currency: "USD", want: "12.30"},
		{name: "padded fraction", minor: 5, currency: "USD", want: "0.05"},
		{name: "negative fraction", minor: -5, currency: "USD", want: "-0.05"},
		{name: "zero", minor: 0, currency: "USD", want: "0.00"},
		{name: "zero decimal currency", minor: 1200, currency: "JPY", want: "1200"},
		{name: "negative zero decimal currency", minor: -1200, currency: "JPY", want: "-1200"},
		{name: "three decimal currency", minor: 1234, currency: "KWD", want: "1.234"},
		{name: "negative three decimal currency", minor: -1, currency: "KWD", want: "-0.001"},
		{name: "max int", minor: math.MaxInt64, currency: "USD", want: "92233720368547758.07"},
		{name: "min int", minor: math.MinInt64, currency: "USD", want: "-92233720368547758.08"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if got := FormatDecimal(test.minor, test.currency); got != test.want {
				t.Errorf("FormatDecimal(%d, %q) = %q, want %q", test.minor, test.currency, got, test.want)
			}
		})
	}
}

func TestRescale(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		amount  int64
		from    Currency
		to      Currency
		want    int64
		wantErr error
	}{
		{name: "same currency", amount: 1055, from: "USD", to: "USD", want: 1055},
		{name: "JPY to USD", amount: 1000, from: "JPY", to: "USD", want: 100000},
		{name: "USD to JPY fitting", amount: 1000, from: "USD", to: "JPY", want: 10},
		{name: "USD to JPY not fitting", amount: 1055, from: "USD", to: "JPY", wantErr: ErrAmountDoesNotFitCurrency},
		{name: "USD to JPY half unit not fitting", amount: 1050, from: "USD", to: "JPY", wantErr: ErrAmountDoesNotFitCurrency},
		{name: "USD to KWD three decimals", amount: 1055, from: "USD", to: "KWD", want: 10550},
		{name: "KWD to USD fitting", amount: 10550, from: "KWD", to: "USD", want: 1055},
		{name: "KWD to USD not fitting", amount: 10555, from: "KWD", to: "USD", wantErr: ErrAmountDoesNotFitCurrency},
		{name: "JPY to KWD", amount: 10, from: "JPY", to: "KWD", want: 10000},
		{name: "negative fitting", amount: -1000, from: "USD", to: "JPY", want: -10},
		{name: "negative not fitting", amount: -1055, from: "USD", to: "JPY", wantErr: ErrAmountDoesNotFitCurrency},
		{name: "zero", amount: 0, from: "JPY", to: "USD", want: 0},
		{name: "overflow", amount: math.MaxInt64, from: "USD", to: "KWD", wantErr: ErrInvalidAmount},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := Rescale(test.amount, test.from, test.to)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("Rescale(%d, %q, %q) error = %v, want %v", test.amount, test.from, test.to, err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("Rescale(%d, %q, %q) unexpected error: %v", test.amount, test.from, test.to, err)
			}
			if got != test.want {
				t.Errorf("Rescale(%d, %q, %q) = %d, want %d", test.amount, test.from, test.to, got, test.want)
			}
		})
	}
}

func TestDecimalRoundTrip(t *testing.T) {
	t.Parallel()

	tests := []struct {
		minor    int64
		currency Currency
	}{
		{minor: 0, currency: "USD"},
		{minor: 1, currency: "USD"},
		{minor: -1, currency: "USD"},
		{minor: 123456, currency: "EUR"},
		{minor: -123456, currency: "CAD"},
		{minor: 1234, currency: "KWD"},
		{minor: -1, currency: "BHD"},
		{minor: 1200, currency: "JPY"},
		{minor: -1200, currency: "JPY"},
		{minor: math.MaxInt64, currency: "USD"},
		{minor: math.MinInt64, currency: "USD"},
	}
	for _, test := range tests {
		parsed, err := ParseDecimal(FormatDecimal(test.minor, test.currency), test.currency)
		if err != nil {
			t.Fatalf("round trip %d %s: %v", test.minor, test.currency, err)
		}
		if parsed != test.minor {
			t.Errorf("round trip %d %s = %d", test.minor, test.currency, parsed)
		}
	}
}
