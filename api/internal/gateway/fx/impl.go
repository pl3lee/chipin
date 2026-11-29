// Package fx fetches exchange rates over HTTP and caches them in Redis for
// twelve hours. Frankfurter is the primary source and publishes only the ECB
// currencies, so the fawazahmed0 currency-api fills the ones it does not. Rates
// are kept as the provider's decimal strings; nothing here converts them to
// floats.
package fx

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/redis/go-redis/v9"
)

const CacheTTL = 12 * time.Hour

const maxResponseBytes = 1 << 20

type FXGatewayImpl struct {
	baseURL          string
	fallbackBaseURLs []string
	redisClient      redis.Cmdable
	httpClient       *http.Client
}

// NewFXGateway builds the gateway. fallbackBaseURLs holds the rate URL prefixes
// tried in order for a currency the primary source does not publish; an empty
// list disables the fallback.
func NewFXGateway(baseURL string, fallbackBaseURLs []string, redisClient redis.Cmdable, httpClient *http.Client) *FXGatewayImpl {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	urls := make([]string, 0, len(fallbackBaseURLs))
	for _, fallbackURL := range fallbackBaseURLs {
		if trimmed := strings.TrimRight(strings.TrimSpace(fallbackURL), "/"); trimmed != "" {
			urls = append(urls, trimmed)
		}
	}

	return &FXGatewayImpl{
		baseURL:          strings.TrimRight(strings.TrimSpace(baseURL), "/"),
		fallbackBaseURLs: urls,
		redisClient:      redisClient,
		httpClient:       httpClient,
	}
}

// GetRates returns the base currency's table: the primary source's quotes, with
// the fallback filling the currencies it does not publish. The fallback also
// answers for a base the primary source does not publish at all. A source that
// fails is reported as ErrRatesUnavailable and never masked by the fallback; a
// currency neither source publishes is a NoRateError. A table served while the
// fallback failed is Partial, because a currency it lacks may still be
// published.
func (g *FXGatewayImpl) GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error) {
	if !base.Valid() {
		return domainfx.Rates{}, fmt.Errorf("%w: %q", domainfx.ErrInvalidBase, base)
	}
	primary, err := g.primaryRates(ctx, base)
	if err != nil {
		return domainfx.Rates{}, err
	}
	fallback, fallbackErr := g.fallbackRates(ctx, base)
	if primary.found {
		switch {
		case fallbackErr != nil:
			partial := primary.rates
			partial.Partial = true
			return partial, nil
		case !fallback.found:
			return primary.rates, nil
		default:
			return primary.rates.Merged(fallback.rates), nil
		}
	}
	switch {
	case fallbackErr != nil:
		return domainfx.Rates{}, fallbackErr
	case fallback.found:
		return fallback.rates, nil
	default:
		return domainfx.Rates{}, domainfx.NoRateError{Currency: base}
	}
}

// sourceRates is one source's answer for a base: its table, or the fact that it
// does not publish that currency.
type sourceRates struct {
	rates domainfx.Rates
	found bool
}

func (g *FXGatewayImpl) primaryRates(ctx context.Context, base money.Currency) (sourceRates, error) {
	key := primaryCacheKey(base)
	if cached, ok := g.cachedRates(ctx, key, base); ok {
		return sourceRates{rates: cached, found: true}, nil
	}
	published, err := g.fetchPrimary(ctx, base)
	if err != nil {
		return sourceRates{}, err
	}
	if published.found {
		g.storeRates(ctx, key, published.rates)
	}

	return published, nil
}

// fallbackRates returns the fallback table, from Redis when it is cached. A
// source without the currency is not an error; an error means every fallback URL
// failed, which only matters when the primary source has nothing.
func (g *FXGatewayImpl) fallbackRates(ctx context.Context, base money.Currency) (sourceRates, error) {
	if len(g.fallbackBaseURLs) == 0 {
		return sourceRates{}, nil
	}
	key := fallbackCacheKey(base)
	if cached, ok := g.cachedRates(ctx, key, base); ok {
		return sourceRates{rates: cached, found: true}, nil
	}
	published, err := g.fetchFallback(ctx, base)
	if err != nil {
		return sourceRates{}, err
	}
	if published.found {
		g.storeRates(ctx, key, published.rates)
	}

	return published, nil
}

func (g *FXGatewayImpl) cachedRates(ctx context.Context, key string, base money.Currency) (domainfx.Rates, bool) {
	if g.redisClient == nil {
		return domainfx.Rates{}, false
	}
	payload, err := g.redisClient.Get(ctx, key).Bytes()
	if err != nil {
		return domainfx.Rates{}, false
	}
	var cached cachedRates
	if err := json.Unmarshal(payload, &cached); err != nil {
		return domainfx.Rates{}, false
	}
	quotes := make(map[money.Currency]string, len(cached.Rates))
	for code, quote := range cached.Rates {
		quotes[money.Currency(code)] = quote
	}
	rates, err := domainfx.NewRates(base, cached.Date, quotes)
	if err != nil {
		return domainfx.Rates{}, false
	}

	return rates, true
}

func (g *FXGatewayImpl) storeRates(ctx context.Context, key string, rates domainfx.Rates) {
	if g.redisClient == nil {
		return
	}
	quotes := make(map[string]string, len(rates.Quotes))
	for currency, quote := range rates.Quotes {
		quotes[currency.String()] = quote
	}
	payload, err := json.Marshal(cachedRates{Date: rates.Date, Rates: quotes})
	if err != nil {
		return
	}
	_ = g.redisClient.Set(ctx, key, payload, CacheTTL).Err()
}

func (g *FXGatewayImpl) fetchPrimary(ctx context.Context, base money.Currency) (sourceRates, error) {
	response, err := g.get(ctx, g.baseURL+"/v1/latest?base="+url.QueryEscape(base.String()))
	if err != nil {
		return sourceRates{}, fmt.Errorf("fetch fx rates: %w: %v", domainfx.ErrRatesUnavailable, err)
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode == http.StatusNotFound {
		return sourceRates{}, nil
	}
	if response.StatusCode != http.StatusOK {
		return sourceRates{}, fmt.Errorf("fetch fx rates: %w: status %d", domainfx.ErrRatesUnavailable, response.StatusCode)
	}

	var body latestResponse
	decoder := json.NewDecoder(io.LimitReader(response.Body, maxResponseBytes))
	if err := decoder.Decode(&body); err != nil {
		return sourceRates{}, fmt.Errorf("decode fx rates: %w: %v", domainfx.ErrRatesUnavailable, err)
	}
	quotes := make(map[money.Currency]string, len(body.Rates))
	for code, quote := range body.Rates {
		quotes[money.Currency(code)] = quote.String()
	}
	rates, err := domainfx.NewRates(base, body.Date, quotes)
	if err != nil {
		return sourceRates{}, fmt.Errorf("validate fx rates: %w: %v", domainfx.ErrRatesUnavailable, err)
	}

	return sourceRates{rates: rates, found: true}, nil
}

// fetchFallback tries the fallback URLs in order and returns the first answer. A
// URL that does not publish the currency is an answer; a URL that fails lets the
// next one, the documented mirror, answer instead.
func (g *FXGatewayImpl) fetchFallback(ctx context.Context, base money.Currency) (sourceRates, error) {
	var failure error
	for _, baseURL := range g.fallbackBaseURLs {
		published, err := g.fetchFallbackURL(ctx, baseURL, base)
		if err != nil {
			failure = err
			continue
		}
		return published, nil
	}

	return sourceRates{}, fmt.Errorf("fetch fallback fx rates: %w: %v", domainfx.ErrRatesUnavailable, failure)
}

func (g *FXGatewayImpl) fetchFallbackURL(ctx context.Context, baseURL string, base money.Currency) (sourceRates, error) {
	response, err := g.get(ctx, baseURL+"/"+strings.ToLower(base.String())+".min.json")
	if err != nil {
		return sourceRates{}, err
	}
	defer func() { _ = response.Body.Close() }()
	if response.StatusCode == http.StatusNotFound {
		return sourceRates{}, nil
	}
	if response.StatusCode != http.StatusOK {
		return sourceRates{}, fmt.Errorf("status %d", response.StatusCode)
	}

	var tables map[string]json.RawMessage
	decoder := json.NewDecoder(io.LimitReader(response.Body, maxResponseBytes))
	if err := decoder.Decode(&tables); err != nil {
		return sourceRates{}, fmt.Errorf("decode fallback fx rates: %w", err)
	}
	document, err := decodeFallback(tables, base)
	if err != nil {
		return sourceRates{}, fmt.Errorf("decode fallback fx rates: %w", err)
	}
	if !document.published {
		return sourceRates{}, nil
	}
	rates, err := document.rates(base)
	if err != nil {
		return sourceRates{}, fmt.Errorf("validate fallback fx rates: %w", err)
	}

	return sourceRates{rates: rates, found: true}, nil
}

func (g *FXGatewayImpl) get(ctx context.Context, endpoint string) (*http.Response, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, endpoint, nil)
	if err != nil {
		return nil, fmt.Errorf("build fx rates request: %w", err)
	}

	return g.httpClient.Do(request)
}

// fallbackDocument is the fallback source's answer for one base: its quote date
// and the quotes keyed by the source's lowercase code.
type fallbackDocument struct {
	Date      string
	Quotes    map[string]json.Number
	published bool
}

func decodeFallback(tables map[string]json.RawMessage, base money.Currency) (fallbackDocument, error) {
	quotes, ok := tables[strings.ToLower(base.String())]
	if !ok {
		return fallbackDocument{}, nil
	}
	document := fallbackDocument{published: true}
	if err := json.Unmarshal(quotes, &document.Quotes); err != nil {
		return fallbackDocument{}, err
	}
	if date, ok := tables["date"]; ok {
		if err := json.Unmarshal(date, &document.Date); err != nil {
			return fallbackDocument{}, err
		}
	}

	return document, nil
}

// rates keeps the codes ChipIn can hold. The source lists crypto tickers and
// non-ISO codes beside the currencies, and money.Currency is the code check
// ChipIn accepts.
func (d fallbackDocument) rates(base money.Currency) (domainfx.Rates, error) {
	quotes := make(map[money.Currency]string, len(d.Quotes))
	for code, quote := range d.Quotes {
		currency := money.Currency(strings.ToUpper(code))
		if !currency.Valid() {
			continue
		}
		rate, err := domainfx.ParseRate(quote.String())
		if err != nil || rate.Sign() <= 0 {
			continue
		}
		quotes[currency] = quote.String()
	}

	return domainfx.NewRates(base, d.Date, quotes)
}

func primaryCacheKey(base money.Currency) string {
	return "fx:latest:" + base.String()
}

func fallbackCacheKey(base money.Currency) string {
	return "fx:fallback:latest:" + base.String()
}

// latestResponse is the primary provider's document. Rates are json.Number so
// the provider's decimal text is kept exactly instead of passing through a
// float.
type latestResponse struct {
	Base  string                 `json:"base"`
	Date  string                 `json:"date"`
	Rates map[string]json.Number `json:"rates"`
}

type cachedRates struct {
	Date  string            `json:"date"`
	Rates map[string]string `json:"rates"`
}
