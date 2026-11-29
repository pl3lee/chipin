package rates

import (
	"context"
	"testing"

	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestCacheKeepsConvertingTheOtherCurrenciesWhenOneHasNoRate(t *testing.T) {
	t.Parallel()

	gateway := NewGatewayMock(t)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("TWD")).
		Return(domainfx.Rates{}, domainfx.NoRateError{Currency: "TWD"}).Once()
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("THB")).
		Return(domainfx.Rates{Base: "THB", Date: "2026-11-27", Quotes: map[money.Currency]string{"CAD": "0.0388"}}, nil).Once()
	cache := NewCache(gateway)

	missing, err := cache.Convert(context.Background(), 1000000, "TWD", "CAD")
	var noRate domainfx.NoRateError
	require.ErrorAs(t, err, &noRate)
	require.Equal(t, money.Currency("TWD"), noRate.Currency)
	require.Equal(t, Converted{}, missing)

	_, err = cache.Convert(context.Background(), 1000000, "TWD", "CAD")
	require.ErrorAs(t, err, &noRate, "a currency without a rate is remembered")

	converted, err := cache.Convert(context.Background(), 1000000, "THB", "CAD")
	require.NoError(t, err)
	require.Equal(t, Converted{AmountMinor: 38800, RatesDate: "2026-11-27"}, converted)
}

func TestCacheFailsFastAfterAnOutage(t *testing.T) {
	t.Parallel()

	gateway := NewGatewayMock(t)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).
		Return(domainfx.Rates{}, domainfx.ErrRatesUnavailable).Once()
	cache := NewCache(gateway)

	_, err := cache.Convert(context.Background(), 100, "EUR", "USD")
	require.ErrorIs(t, err, domainfx.ErrRatesUnavailable)

	_, err = cache.Convert(context.Background(), 100, "USD", "EUR")
	require.ErrorIs(t, err, domainfx.ErrRatesUnavailable)
}
