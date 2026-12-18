package conversions_test

import (
	"errors"
	"fmt"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	conversionsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/conversions"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const previewPath = "/v1/conversions/preview?group_id=019d37b7-0001-7aaa-8aaa-000000000002&currency=CAD"

func newConversionsHandler(t *testing.T, service conversionsapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		conversionsapi.RegisterRoutes(api, service, authService)
	})
}

func newAuthService(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{Name: "Alex Rivera", DefaultCurrency: "CAD"},
	}, nil)

	return authSvc
}

func TestConversionsRoutes_PreviewNamesTheCurrencyWithoutARate(t *testing.T) {
	t.Parallel()

	service := conversionsapi.NewServiceMock(t)
	service.EXPECT().Preview(mock.Anything, mock.Anything).
		Return(conversionservice.PreviewOutput{}, fmt.Errorf("plan TWD to CAD: %w", domainfx.NoRateError{Currency: "TWD"}))
	handler := newConversionsHandler(t, service, newAuthService(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, previewPath, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "ChipIn has no exchange rate for TWD, so it cannot convert these balances.",
		Key:    sharedapi.ErrorKeyInvalidCurrency,
	}, body))
}

func TestConversionsRoutes_CreateNamesTheCurrencyWithoutARate(t *testing.T) {
	t.Parallel()

	service := conversionsapi.NewServiceMock(t)
	service.EXPECT().Create(mock.Anything, mock.Anything).
		Return(conversionservice.Conversion{}, fmt.Errorf("plan TWD to CAD: %w", domainfx.NoRateError{Currency: "TWD"}))
	handler := newConversionsHandler(t, service, newAuthService(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/conversions",
		map[string]string{"group_id": "019d37b7-0001-7aaa-8aaa-000000000002", "currency": "CAD"}, &body,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "ChipIn has no exchange rate for TWD, so it cannot convert these balances.",
		Key:    sharedapi.ErrorKeyInvalidCurrency,
	}, body))
}

func TestConversionsRoutes_CreateRejectsAMalformedDate(t *testing.T) {
	t.Parallel()

	service := conversionsapi.NewServiceMock(t)
	handler := newConversionsHandler(t, service, newAuthService(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/conversions",
		map[string]string{"group_id": "019d37b7-0001-7aaa-8aaa-000000000002", "currency": "CAD", "date": "6 Dec 2026"}, &body,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "date must be a date in YYYY-MM-DD",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestConversionsRoutes_PreviewReportsATemporaryOutage(t *testing.T) {
	t.Parallel()

	service := conversionsapi.NewServiceMock(t)
	service.EXPECT().Preview(mock.Anything, mock.Anything).
		Return(conversionservice.PreviewOutput{}, fmt.Errorf("plan USD to CAD: %w", domainfx.ErrRatesUnavailable))
	handler := newConversionsHandler(t, service, newAuthService(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, previewPath, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusServiceUnavailable, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusServiceUnavailable,
		Title:  "Service Unavailable",
		Detail: "Exchange rates are unavailable right now. Try again later.",
		Key:    sharedapi.ErrorKeyRatesUnavailable,
	}, body))
}

func TestConversionsRoutes_PreviewKeepsTheOtherRateErrors(t *testing.T) {
	t.Parallel()

	service := conversionsapi.NewServiceMock(t)
	service.EXPECT().Preview(mock.Anything, mock.Anything).
		Return(conversionservice.PreviewOutput{}, fmt.Errorf("plan USD to CAD: %w", errors.New("boom")))
	handler := newConversionsHandler(t, service, newAuthService(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, previewPath, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusInternalServerError, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusInternalServerError,
		Title:  "Internal Server Error",
		Detail: "Internal Server Error",
		Key:    sharedapi.ErrorKeyInternalError,
	}, body))
}
