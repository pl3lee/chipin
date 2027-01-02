package fx_test

import (
	"math/big"
	"testing"

	"pgregory.net/rapid"

	"github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

func TestConvertRoundsToTheNearestUnit(t *testing.T) {
	t.Parallel()

	currencies := rapid.SampledFrom([]money.Currency{"JPY", "USD", "KWD"})
	rapid.Check(t, func(t *rapid.T) {
		amount := rapid.Int64Range(-1_000_000_000, 1_000_000_000).Draw(t, "amount")
		from := currencies.Draw(t, "from")
		to := currencies.Draw(t, "to")
		rate := big.NewRat(rapid.Int64Range(1, 10_000_000).Draw(t, "rate"), 10_000)

		got, err := fx.Convert(amount, from, to, rate)
		if err != nil {
			t.Fatalf("Convert() error: %v", err)
		}
		exact := decimal(t, amount, from)
		if from != to {
			exact.Mul(exact, rate)
		}
		off := exact.Sub(decimal(t, got, to), exact)
		halfUnit := new(big.Rat).Mul(decimal(t, 1, to), big.NewRat(1, 2))
		if off.Abs(off).Cmp(halfUnit) > 0 {
			t.Fatalf("Convert(%d %s at %s) = %d %s, more than half a unit off", amount, from, rate.FloatString(4), got, to)
		}
		mirrored, err := fx.Convert(-amount, from, to, rate)
		if err != nil || mirrored != -got {
			t.Fatalf("Convert(%d) = %d, %v, want %d", -amount, mirrored, err, -got)
		}
	})
}

func decimal(t *rapid.T, minor int64, currency money.Currency) *big.Rat {
	value, ok := new(big.Rat).SetString(money.FormatDecimal(minor, currency))
	if !ok {
		t.Fatalf("%d %s has no decimal form", minor, currency)
	}
	return value
}
