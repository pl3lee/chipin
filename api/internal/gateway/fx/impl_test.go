package fx_test

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"

	miniredis "github.com/alicebob/miniredis/v2"
	"github.com/google/go-cmp/cmp"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	gatewayfx "github.com/pl3lee/chipin/api/internal/gateway/fx"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
)

const (
	providerBody    = `{"amount":1.0,"base":"USD","date":"2026-11-19","rates":{"EUR":0.9213,"JPY":170.12}}`
	cadProviderBody = `{"amount":1.0,"base":"CAD","date":"2026-11-27","rates":{"EUR":0.6407,"THB":23.819}}`
	fallbackBody    = `{"date":"2026-11-28","twd":{"1inch":0.53533421,"usdt":0.031,"eur":0.0271,"cad":0.042500000000000001}}`
	cadFallbackBody = `{"date":"2026-11-29","cad":{"eur":0.6411,"thb":23.8415713,"twd":23.14351508}}`
)

const (
	providerPath    = "/v1/latest"
	fallbackTWDPath = "/currencies/twd.min.json"
	fallbackCADPath = "/currencies/cad.min.json"
)

// sourceStub is one rate source. A path without a route answers 404, the status
// the providers use for a currency they do not publish.
type sourceStub struct {
	mu       sync.Mutex
	requests []string
	routes   map[string]sourceRoute
}

type sourceRoute struct {
	status int
	body   string
}

func (s *sourceStub) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		s.requests = append(s.requests, r.URL.Path)
		route, ok := s.routes[r.URL.Path]
		s.mu.Unlock()
		if !ok {
			w.WriteHeader(http.StatusNotFound)
			_, _ = w.Write([]byte(`{"message":"not found"}`))
			return
		}
		if route.status != 0 {
			w.WriteHeader(route.status)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(route.body))
	})
}

func (s *sourceStub) hits() []string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]string(nil), s.requests...)
}

func newSource(t *testing.T, routes map[string]sourceRoute) (*httptest.Server, *sourceStub) {
	t.Helper()

	stub := &sourceStub{routes: routes}
	server := httptest.NewServer(stub.handler())
	t.Cleanup(server.Close)

	return server, stub
}

// fallbackURL is a stub's rate prefix, the part the provider serves its
// currencies under.
func fallbackURL(server *httptest.Server) string {
	return server.URL + "/currencies"
}

func newRedis(t *testing.T) (*redis.Client, *miniredis.Miniredis) {
	t.Helper()

	miniRedis := miniredis.RunT(t)
	client := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = client.Close() })

	return client, miniRedis
}

// newGateway wires the gateway to a primary stub and, when fallbackURLs is not
// empty, the fallback stubs given in the same order.
func newGateway(t *testing.T, primary *httptest.Server, fallbackURLs ...string) (*gatewayfx.FXGatewayImpl, *miniredis.Miniredis) {
	t.Helper()

	client, miniRedis := newRedis(t)

	return gatewayfx.NewFXGateway(primary.URL, fallbackURLs, client, nil), miniRedis
}

func TestFXGatewayGetRatesFetchesAndParsesDecimalStrings(t *testing.T) {
	t.Parallel()

	primary, primaryStub := newSource(t, map[string]sourceRoute{
		providerPath: {body: providerBody},
	})
	gateway, _ := newGateway(t, primary)

	rates, err := gateway.GetRates(context.Background(), "USD")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainfx.Rates{
		Base:       "USD",
		Date:       "2026-11-19",
		Quotes:     map[money.Currency]string{"EUR": "0.9213", "JPY": "170.12"},
		QuoteDates: map[money.Currency]string{"EUR": "2026-11-19", "JPY": "2026-11-19"},
	}, rates))
	require.Equal(t, []string{providerPath}, primaryStub.hits())
}

func TestFXGatewayGetRatesCachesForTwelveHours(t *testing.T) {
	t.Parallel()

	primary, primaryStub := newSource(t, map[string]sourceRoute{
		providerPath: {body: providerBody},
	})
	gateway, miniRedis := newGateway(t, primary)
	ctx := context.Background()

	_, err := gateway.GetRates(ctx, "USD")
	require.NoError(t, err)
	require.True(t, miniRedis.Exists("fx:latest:USD"))
	ttl := miniRedis.TTL("fx:latest:USD")
	require.Greater(t, ttl, 11*time.Hour)
	require.LessOrEqual(t, ttl, gatewayfx.CacheTTL)

	_, err = gateway.GetRates(ctx, "USD")
	require.NoError(t, err)
	require.Len(t, primaryStub.hits(), 1)

	miniRedis.FastForward(gatewayfx.CacheTTL + time.Minute)

	_, err = gateway.GetRates(ctx, "USD")
	require.NoError(t, err)
	require.Len(t, primaryStub.hits(), 2)
}

func TestFXGatewayGetRatesReportsUnavailableProvider(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, map[string]sourceRoute{
		providerPath: {status: http.StatusInternalServerError},
	})
	fallback, fallbackStub := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {body: fallbackBody},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))

	_, err := gateway.GetRates(context.Background(), "USD")
	require.ErrorIs(t, err, domainfx.ErrRatesUnavailable)
	require.Empty(t, fallbackStub.hits(), "an outage must not be masked by the fallback")
}

func TestFXGatewayGetRatesFallsBackWhenThePrimaryDoesNotPublishTheBase(t *testing.T) {
	t.Parallel()

	primary, primaryStub := newSource(t, nil)
	fallback, _ := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {body: fallbackBody},
	})
	gateway, miniRedis := newGateway(t, primary, fallbackURL(fallback))

	rates, err := gateway.GetRates(context.Background(), "TWD")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainfx.Rates{
		Base:       "TWD",
		Date:       "2026-11-28",
		Quotes:     map[money.Currency]string{"CAD": "0.042500000000000001", "EUR": "0.0271"},
		QuoteDates: map[money.Currency]string{"CAD": "2026-11-28", "EUR": "2026-11-28"},
	}, rates))
	require.Equal(t, []string{providerPath}, primaryStub.hits())
	require.True(t, miniRedis.Exists("fx:fallback:latest:TWD"))
	require.Greater(t, miniRedis.TTL("fx:fallback:latest:TWD"), 11*time.Hour)
}

func TestFXGatewayGetRatesFillsOnlyTheQuotesThePrimaryLacks(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, map[string]sourceRoute{
		providerPath: {body: cadProviderBody},
	})
	fallback, fallbackStub := newSource(t, map[string]sourceRoute{
		fallbackCADPath: {body: cadFallbackBody},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))

	rates, err := gateway.GetRates(context.Background(), "CAD")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainfx.Rates{
		Base:       "CAD",
		Date:       "2026-11-29",
		Quotes:     map[money.Currency]string{"EUR": "0.6407", "THB": "23.819", "TWD": "23.14351508"},
		QuoteDates: map[money.Currency]string{"EUR": "2026-11-27", "THB": "2026-11-27", "TWD": "2026-11-29"},
	}, rates))
	require.Equal(t, []string{fallbackCADPath}, fallbackStub.hits())
}

func TestFXGatewayGetRatesKeepsThePrimaryTableWhenTheFallbackFails(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, map[string]sourceRoute{
		providerPath: {body: providerBody},
	})
	fallback, _ := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {status: http.StatusInternalServerError},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))

	rates, err := gateway.GetRates(context.Background(), "USD")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainfx.Rates{
		Base:       "USD",
		Date:       "2026-11-19",
		Quotes:     map[money.Currency]string{"EUR": "0.9213", "JPY": "170.12"},
		QuoteDates: map[money.Currency]string{"EUR": "2026-11-19", "JPY": "2026-11-19"},
	}, rates))
}

func TestFXGatewayGetRatesMarksATablePartialWhenTheFallbackFails(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, map[string]sourceRoute{
		providerPath: {body: cadProviderBody},
	})
	fallback, fallbackStub := newSource(t, map[string]sourceRoute{
		fallbackCADPath: {status: http.StatusInternalServerError},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))

	rates, err := gateway.GetRates(context.Background(), "CAD")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainfx.Rates{
		Base:       "CAD",
		Date:       "2026-11-27",
		Quotes:     map[money.Currency]string{"EUR": "0.6407", "THB": "23.819"},
		QuoteDates: map[money.Currency]string{"EUR": "2026-11-27", "THB": "2026-11-27"},
		Partial:    true,
	}, rates))
	require.Equal(t, []string{fallbackCADPath}, fallbackStub.hits())
}

func TestFXGatewayGetRatesUsesTheMirrorWhenTheCDNFails(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, nil)
	cdn, cdnStub := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {status: http.StatusInternalServerError},
	})
	mirror, mirrorStub := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {body: fallbackBody},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(cdn), fallbackURL(mirror))

	rates, err := gateway.GetRates(context.Background(), "TWD")
	require.NoError(t, err)
	require.Equal(t, "2026-11-28", rates.Date)
	require.Equal(t, "0.042500000000000001", rates.Quotes["CAD"])
	require.Equal(t, []string{fallbackTWDPath}, cdnStub.hits())
	require.Equal(t, []string{fallbackTWDPath}, mirrorStub.hits())
}

func TestFXGatewayGetRatesCachesTheFallbackTable(t *testing.T) {
	t.Parallel()

	primary, primaryStub := newSource(t, nil)
	fallback, fallbackStub := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {body: fallbackBody},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))
	ctx := context.Background()

	_, err := gateway.GetRates(ctx, "TWD")
	require.NoError(t, err)
	_, err = gateway.GetRates(ctx, "TWD")
	require.NoError(t, err)

	require.Len(t, fallbackStub.hits(), 1)
	require.Len(t, primaryStub.hits(), 2)
}

func TestFXGatewayGetRatesDisablesTheFallbackWithoutAURL(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, nil)
	gateway, _ := newGateway(t, primary)

	_, err := gateway.GetRates(context.Background(), "TWD")
	var noRate domainfx.NoRateError
	require.ErrorAs(t, err, &noRate)
	require.Equal(t, money.Currency("TWD"), noRate.Currency)
	require.ErrorIs(t, err, domainfx.ErrRateNotFound)
}

func TestFXGatewayGetRatesReportsACurrencyNoSourcePublishes(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, nil)
	fallback, _ := newSource(t, nil)
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))

	_, err := gateway.GetRates(context.Background(), "TWD")
	var noRate domainfx.NoRateError
	require.ErrorAs(t, err, &noRate)
	require.Equal(t, money.Currency("TWD"), noRate.Currency)
}

func TestFXGatewayGetRatesReportsAnOutageWhenOnlyTheFallbackAnswers(t *testing.T) {
	t.Parallel()

	primary, _ := newSource(t, nil)
	fallback, _ := newSource(t, map[string]sourceRoute{
		fallbackTWDPath: {status: http.StatusBadGateway},
	})
	gateway, _ := newGateway(t, primary, fallbackURL(fallback))

	_, err := gateway.GetRates(context.Background(), "TWD")
	require.ErrorIs(t, err, domainfx.ErrRatesUnavailable)
}

func TestFXGatewayGetRatesRejectsInvalidBase(t *testing.T) {
	t.Parallel()

	primary, primaryStub := newSource(t, map[string]sourceRoute{
		providerPath: {body: providerBody},
	})
	gateway, _ := newGateway(t, primary)

	_, err := gateway.GetRates(context.Background(), "usd")
	require.True(t, errors.Is(err, domainfx.ErrInvalidBase))
	require.Empty(t, primaryStub.hits())
}

func TestFXGatewayGetRatesIgnoresCorruptCache(t *testing.T) {
	t.Parallel()

	primary, primaryStub := newSource(t, map[string]sourceRoute{
		providerPath: {body: providerBody},
	})
	gateway, miniRedis := newGateway(t, primary)
	require.NoError(t, miniRedis.Set("fx:latest:USD", "not json"))

	rates, err := gateway.GetRates(context.Background(), "USD")
	require.NoError(t, err)
	require.Equal(t, "2026-11-19", rates.Date)
	require.Len(t, primaryStub.hits(), 1)
}
