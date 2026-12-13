package fx_test

import (
	"errors"
	"math/big"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

func TestConvert(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		amount  int64
		from    money.Currency
		to      money.Currency
		rate    string
		want    int64
		wantErr error
	}{
		{name: "same currency ignores the rate", amount: 8420, from: "USD", to: "USD", rate: "0.5", want: 8420},
		{name: "euro to dollar with four decimals", amount: 8420, from: "EUR", to: "USD", rate: "1.0854", want: 9139},
		{name: "dollar to euro with four decimals", amount: 8420, from: "USD", to: "EUR", rate: "0.9213", want: 7757},
		{name: "rounds a half up", amount: 1, from: "USD", to: "JPY", rate: "50", want: 1},
		{name: "rounds a negative half away from zero", amount: -1, from: "USD", to: "JPY", rate: "50", want: -1},
		{name: "wider source exponent", amount: 1200, from: "JPY", to: "USD", rate: "0.0067", want: 804},
		{name: "three decimal source exponent", amount: 1234, from: "KWD", to: "USD", rate: "3.26", want: 402},
		{name: "zero amount", amount: 0, from: "USD", to: "EUR", rate: "0.9213", want: 0},
		{name: "missing rate", amount: 100, from: "USD", to: "EUR", rate: "", wantErr: fx.ErrInvalidRate},
		{name: "negative rate", amount: 100, from: "USD", to: "EUR", rate: "-1", wantErr: fx.ErrInvalidRate},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			var rate *big.Rat
			if tt.rate != "" {
				parsed, err := fx.ParseRate(tt.rate)
				if err != nil {
					t.Fatalf("parse rate %q: %v", tt.rate, err)
				}
				rate = parsed
			}

			got, err := fx.Convert(tt.amount, tt.from, tt.to, rate)
			if tt.wantErr != nil {
				if !errors.Is(err, tt.wantErr) {
					t.Fatalf("error = %v, want it to wrap %v", err, tt.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("Convert() error = %v", err)
			}
			if diff := cmp.Diff(tt.want, got); diff != "" {
				t.Fatalf("Convert() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestRatesConvert(t *testing.T) {
	t.Parallel()

	rates, err := fx.NewRates("EUR", "2026-11-19", map[money.Currency]string{
		"USD": "1.0854",
		"JPY": "170.12",
	})
	if err != nil {
		t.Fatalf("NewRates() error = %v", err)
	}

	got, err := rates.Convert(8420, "USD")
	if err != nil {
		t.Fatalf("Rates.Convert() error = %v", err)
	}
	if diff := cmp.Diff(int64(9139), got); diff != "" {
		t.Fatalf("Rates.Convert() mismatch (-want +got):\n%s", diff)
	}

	got, err = rates.Convert(8420, "EUR")
	if err != nil {
		t.Fatalf("Rates.Convert() base currency error = %v", err)
	}
	if diff := cmp.Diff(int64(8420), got); diff != "" {
		t.Fatalf("Rates.Convert() base currency mismatch (-want +got):\n%s", diff)
	}

	if _, err := rates.Convert(100, "GBP"); !errors.Is(err, fx.ErrRateNotFound) {
		t.Fatalf("Rates.Convert() missing quote error = %v, want %v", err, fx.ErrRateNotFound)
	}
}

func TestRatesMerged(t *testing.T) {
	t.Parallel()

	primary, err := fx.NewRates("CAD", "2026-11-27", map[money.Currency]string{"THB": "23.819"})
	if err != nil {
		t.Fatalf("NewRates() error = %v", err)
	}
	fallback, err := fx.NewRates("CAD", "2026-11-29", map[money.Currency]string{"THB": "23.8415713", "TWD": "23.14351508"})
	if err != nil {
		t.Fatalf("NewRates() error = %v", err)
	}
	otherBase, err := fx.NewRates("TWD", "2026-11-29", map[money.Currency]string{"CAD": "0.0425"})
	if err != nil {
		t.Fatalf("NewRates() error = %v", err)
	}

	tests := []struct {
		name  string
		other fx.Rates
		want  fx.Rates
	}{
		{
			name:  "keeps the primary quote and takes the missing one",
			other: fallback,
			want: fx.Rates{
				Base:       "CAD",
				Date:       "2026-11-29",
				Quotes:     map[money.Currency]string{"THB": "23.819", "TWD": "23.14351508"},
				QuoteDates: map[money.Currency]string{"THB": "2026-11-27", "TWD": "2026-11-29"},
			},
		},
		{
			name:  "ignores a table on another base",
			other: otherBase,
			want:  primary,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(tt.want, primary.Merged(tt.other)); diff != "" {
				t.Fatalf("Rates.Merged() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestRatesMergedCarriesEachQuotesOwnDate(t *testing.T) {
	t.Parallel()

	primary, err := fx.NewRates("CAD", "2026-11-27", map[money.Currency]string{"THB": "23.819"})
	if err != nil {
		t.Fatalf("NewRates() error = %v", err)
	}
	fallback, err := fx.NewRates("CAD", "2026-11-29", map[money.Currency]string{"THB": "23.8415713", "TWD": "23.14351508"})
	if err != nil {
		t.Fatalf("NewRates() error = %v", err)
	}

	merged := primary.Merged(fallback)
	if diff := cmp.Diff(map[money.Currency]string{"THB": "2026-11-27", "TWD": "2026-11-29"}, merged.QuoteDates); diff != "" {
		t.Fatalf("Merged() quote dates mismatch (-want +got):\n%s", diff)
	}
}

func TestNewRatesRejectsInvalidInput(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		base   money.Currency
		date   string
		quotes map[money.Currency]string
		want   error
	}{
		{name: "lowercase base", base: "usd", date: "2026-11-19", want: fx.ErrInvalidBase},
		{name: "bad date", base: "USD", date: "19/11/2026", want: fx.ErrInvalidDate},
		{name: "bad quote", base: "USD", date: "2026-11-19", quotes: map[money.Currency]string{"EUR": "abc"}, want: fx.ErrInvalidRate},
		{name: "zero quote", base: "USD", date: "2026-11-19", quotes: map[money.Currency]string{"EUR": "0"}, want: fx.ErrInvalidRate},
		{name: "bad quote currency", base: "USD", date: "2026-11-19", quotes: map[money.Currency]string{"eur": "0.9"}, want: fx.ErrInvalidRate},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := fx.NewRates(tt.base, tt.date, tt.quotes)
			if !errors.Is(err, tt.want) {
				t.Fatalf("NewRates() error = %v, want %v", err, tt.want)
			}
		})
	}
}

func TestParseRate(t *testing.T) {
	t.Parallel()

	tests := []struct {
		text    string
		want    string
		wantErr bool
	}{
		{text: "0.9213", want: "9213/10000"},
		{text: "170.12", want: "4253/25"},
		{text: " 1.5 ", want: "3/2"},
		{text: "-0.5", want: "-1/2"},
		{text: ".5", want: "1/2"},
		{text: "5.", wantErr: true},
		{text: "1e3", wantErr: true},
		{text: "1/2", wantErr: true},
		{text: "", wantErr: true},
	}

	for _, tt := range tests {
		t.Run(tt.text, func(t *testing.T) {
			t.Parallel()

			rate, err := fx.ParseRate(tt.text)
			if tt.wantErr {
				if err == nil {
					t.Fatalf("ParseRate(%q) error = nil, want an error", tt.text)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseRate(%q) error = %v", tt.text, err)
			}
			if diff := cmp.Diff(tt.want, rate.RatString()); diff != "" {
				t.Fatalf("ParseRate(%q) mismatch (-want +got):\n%s", tt.text, diff)
			}
		})
	}
}
