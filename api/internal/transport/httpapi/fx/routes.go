// Package fx serves exchange rates for the person's default currency or a
// requested base.
package fx

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

// RatesResponseBody is one base currency's rates, decimal strings keyed by
// currency code.
type RatesResponseBody struct {
	Base  string            `json:"base"`
	Date  string            `json:"date"`
	Rates map[string]string `json:"rates"`
}

type GetRatesInput struct {
	Authorization string `header:"Authorization"`
	Base          string `query:"base"`
}

type GetRatesOutput struct {
	Body RatesResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}
	huma.Get(api, "/v1/fx/rates", h.getRates, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"base": "USD"},
		Response: map[string]any{
			"base":  "USD",
			"date":  "2026-11-19",
			"rates": map[string]any{"EUR": "0.9213", "GBP": "0.7921"},
		},
	}))
}

func (h Handler) getRates(ctx context.Context, input *GetRatesInput) (*GetRatesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	base := money.Currency(authenticated.User.NormalizedDefaultCurrency())
	if input.Base != "" {
		parsed, parseErr := money.ParseCurrency(input.Base)
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, "base must be a three-letter ISO 4217 currency code")
		}
		base = parsed
	}

	rates, ratesErr := h.service.GetRates(ctx, base)
	if ratesErr != nil {
		return nil, sharedapi.InternalError(ctx, ratesErr)
	}

	return &GetRatesOutput{Body: RatesResponseBody{
		Base:  rates.Base.String(),
		Date:  rates.Date,
		Rates: ratesToStringMap(rates.Quotes),
	}}, nil
}

func ratesToStringMap(quotes map[money.Currency]string) map[string]string {
	rates := make(map[string]string, len(quotes))
	for currency, quote := range quotes {
		rates[currency.String()] = quote
	}
	return rates
}
