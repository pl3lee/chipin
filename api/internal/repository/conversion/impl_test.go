package conversion

import (
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/pl3lee/chipin/api/internal/domain/money"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	"github.com/stretchr/testify/require"
)

func TestToDomainReadsFlatRatesWithoutRateDates(t *testing.T) {
	t.Parallel()

	conversion, err := toDomain(sqlc.CurrencyConversion{
		Currency:  "CAD",
		Rates:     []byte(`{"USD":"1.35"}`),
		RatesDate: "2026-11-19",
		Legs:      []byte(`[]`),
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(map[money.Currency]string{"USD": "1.35"}, conversion.Table.Quotes))
	require.Empty(t, conversion.Table.QuoteDates)
}

func TestToDomainReadsRateDates(t *testing.T) {
	t.Parallel()

	conversion, err := toDomain(sqlc.CurrencyConversion{
		Currency:  "USD",
		Rates:     []byte(`{"CAD":"0.8","EUR":"1.15"}`),
		RateDates: []byte(`{"CAD":"2026-11-18","EUR":"2026-11-19"}`),
		RatesDate: "2026-11-19",
		Legs:      []byte(`[]`),
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(map[money.Currency]string{"CAD": "0.8", "EUR": "1.15"}, conversion.Table.Quotes))
	require.Empty(t, cmp.Diff(map[money.Currency]string{"CAD": "2026-11-18", "EUR": "2026-11-19"}, conversion.Table.QuoteDates))
}
