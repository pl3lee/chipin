package fx_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	fxapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/fx"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func newFXHandler(t *testing.T, service fxapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		fxapi.RegisterRoutes(api, service, authService)
	})
}

func newAuthService(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{Name: "Alex Rivera", DefaultCurrency: "EUR"},
	}, nil)

	return authSvc
}

func TestFXRoutes_GetRates(t *testing.T) {
	t.Parallel()

	authSvc := newAuthService(t)
	service := fxapi.NewServiceMock(t)
	service.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base:   "EUR",
		Date:   "2026-11-19",
		Quotes: map[money.Currency]string{"USD": "1.0854", "JPY": "170.12"},
	}, nil)

	handler := newFXHandler(t, service, authSvc)

	var body fxapi.RatesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/fx/rates", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(fxapi.RatesResponseBody{
		Base:  "EUR",
		Date:  "2026-11-19",
		Rates: map[string]string{"USD": "1.0854", "JPY": "170.12"},
	}, body))
}

func TestFXRoutes_GetRatesForRequestedBase(t *testing.T) {
	t.Parallel()

	authSvc := newAuthService(t)
	service := fxapi.NewServiceMock(t)
	service.EXPECT().GetRates(mock.Anything, money.Currency("USD")).Return(domainfx.Rates{
		Base:   "USD",
		Date:   "2026-11-19",
		Quotes: map[money.Currency]string{"EUR": "0.9213"},
	}, nil)

	handler := newFXHandler(t, service, authSvc)

	var body fxapi.RatesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/fx/rates?base=USD", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(fxapi.RatesResponseBody{
		Base:  "USD",
		Date:  "2026-11-19",
		Rates: map[string]string{"EUR": "0.9213"},
	}, body))
}

func TestFXRoutes_GetRatesRejectsInvalidBase(t *testing.T) {
	t.Parallel()

	authSvc := newAuthService(t)
	service := fxapi.NewServiceMock(t)

	handler := newFXHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/fx/rates?base=dollars", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "base must be a three-letter ISO 4217 currency code",
		Key:    sharedapi.ErrorKeyInvalidCurrency,
	}, body))
}

func TestFXRoutes_GetRatesReportsGatewayFailure(t *testing.T) {
	t.Parallel()

	authSvc := newAuthService(t)
	service := fxapi.NewServiceMock(t)
	service.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{}, domainfx.ErrRatesUnavailable)

	handler := newFXHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/fx/rates", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	require.Equal(t, "Internal Server Error", body.Detail)
}

func TestFXRoutes_RequiresCredentials(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	service := fxapi.NewServiceMock(t)
	handler := newFXHandler(t, service, authSvc)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/fx/rates", nil, nil), http.StatusUnauthorized)
}
