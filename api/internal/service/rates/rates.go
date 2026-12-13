// Package rates converts money with the FX gateway, fetching each base
// currency's table at most once per request.
package rates

import (
	"context"
	"errors"
	"fmt"

	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

type Gateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

// Cache is the rate tables one request uses. A currency no source publishes is
// remembered on its own, so it costs one call and leaves every other currency
// convertible; a gateway outage makes every later call fail fast.
type Cache struct {
	gateway Gateway
	tables  map[money.Currency]domainfx.Rates
	missing map[money.Currency]struct{}
	failed  bool
}

// LeftOut reports whether err leaves an amount out of a converted figure instead of failing the read: rates are unavailable, or no source publishes the currency.
func LeftOut(err error) bool {
	return errors.Is(err, domainfx.ErrRatesUnavailable) || errors.Is(err, domainfx.ErrRateNotFound)
}

func NewCache(gateway Gateway) *Cache {
	return &Cache{
		gateway: gateway,
		tables:  make(map[money.Currency]domainfx.Rates),
		missing: make(map[money.Currency]struct{}),
	}
}

// Table returns one base currency's table, fetched at most once per request.
func (c *Cache) Table(ctx context.Context, base money.Currency) (domainfx.Rates, error) {
	if table, ok := c.tables[base]; ok {
		return table, nil
	}
	if _, ok := c.missing[base]; ok {
		return domainfx.Rates{}, domainfx.NoRateError{Currency: base}
	}
	if c.gateway == nil {
		return domainfx.Rates{}, domainfx.ErrRatesUnavailable
	}
	if c.failed {
		return domainfx.Rates{}, domainfx.ErrRatesUnavailable
	}
	table, err := c.gateway.GetRates(ctx, base)
	if err != nil {
		var noRate domainfx.NoRateError
		if errors.As(err, &noRate) {
			c.missing[base] = struct{}{}
			return domainfx.Rates{}, err
		}
		c.failed = true
		return domainfx.Rates{}, fmt.Errorf("get %s rates: %w", base, err)
	}
	c.tables[base] = table
	return table, nil
}

// Converted is an amount in another currency plus the date of the quote used.
type Converted struct {
	AmountMinor int64
	RatesDate   string
}

// Convert converts amountMinor from one currency into another using the table
// based on from, which is the same table shape the overall balance total uses.
func (c *Cache) Convert(ctx context.Context, amountMinor int64, from, to money.Currency) (Converted, error) {
	if from == to {
		return Converted{AmountMinor: amountMinor}, nil
	}
	table, err := c.Table(ctx, from)
	if err != nil {
		return Converted{}, err
	}
	converted, err := table.Convert(amountMinor, to)
	if err != nil {
		return Converted{}, err
	}
	return Converted{AmountMinor: converted, RatesDate: table.Date}, nil
}
