package payments_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	expensetransport "github.com/pl3lee/chipin/api/internal/api/expensetransport"
	paymentsapi "github.com/pl3lee/chipin/api/internal/api/payments"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	alex = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000b001"), Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}
	sam  = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000b002"), Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
)

func uid(value byte) uuid.UUID {
	var id uuid.UUID
	id[0] = 0x01
	id[6] = 0x70
	id[15] = value

	return id
}

func samplePayment() domainexpense.Expense {
	created := time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)

	return domainexpense.Expense{
		ID:          uid(1),
		Kind:        domainexpense.KindPayment,
		Description: domainexpense.PaymentDescription,
		Category:    domaincategory.Payment,
		Currency:    "USD",
		TotalMinor:  4210,
		SplitMethod: domainsplit.MethodExact,
		Date:        time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC),
		Notes:       "Lisbon",
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 4210}},
		Shares:      []domainexpense.Share{{Person: sam, OwedMinor: 4210, Value: "4210"}},
		Repeat:      domainexpense.RepeatNone,
		CreatedBy:   alex,
		UpdatedBy:   alex,
		CreatedAt:   created,
		UpdatedAt:   created,
	}
}

func newHandler(t *testing.T, service paymentsapi.PaymentService, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		paymentsapi.RegisterRoutes(api, authService, service)
	})
}

func TestCreatePayment(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().CreatePayment(mock.Anything, mock.MatchedBy(func(input expenseservice.CreatePaymentInput) bool {
		return input.Actor.ID == alex.ID &&
			input.Payment.FromPersonID == alex.ID &&
			input.Payment.ToPersonID == sam.ID &&
			input.Payment.Currency == "USD" &&
			input.Payment.AmountMinor == 4210 &&
			input.Payment.Notes == "Lisbon" &&
			input.Payment.Date.Equal(time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC))
	})).Return(samplePayment(), nil)

	handler := newHandler(t, service, authService)

	request := map[string]any{
		"from_person_id": alex.ID.String(),
		"to_person_id":   sam.ID.String(),
		"currency":       "USD",
		"amount_minor":   4210,
		"date":           "2026-11-20",
		"notes":          "Lisbon",
	}
	var body expensetransport.Expense
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/payments", request, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensetransport.NewExpense(samplePayment()), body))
}

func TestCreatePaymentNormalizesLowercaseCurrency(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	eurPayment := samplePayment()
	eurPayment.Currency = "EUR"
	service.EXPECT().CreatePayment(mock.Anything, mock.MatchedBy(func(input expenseservice.CreatePaymentInput) bool {
		return input.Payment.Currency == "EUR"
	})).Return(eurPayment, nil)

	handler := newHandler(t, service, authService)

	var body expensetransport.Expense
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/payments", map[string]any{
		"from_person_id": alex.ID.String(),
		"to_person_id":   sam.ID.String(),
		"currency":       "eur",
		"amount_minor":   4210,
		"date":           "2026-11-20",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.Equal(t, "EUR", body.Currency)
}

func TestCreatePaymentRejectsBadPersonID(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/payments", map[string]any{
		"from_person_id": "nope",
		"to_person_id":   sam.ID.String(),
		"currency":       "USD",
		"amount_minor":   4210,
		"date":           "2026-11-20",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "from_person_id must be a uuid",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestUpdatePayment(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().UpdatePayment(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdatePaymentInput) bool {
		return input.Actor.ID == alex.ID && input.ExpenseID == uid(1) && input.Payment.AmountMinor == 5000
	})).Return(samplePayment(), nil)

	handler := newHandler(t, service, authService)

	var body expensetransport.Expense
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/payments/"+uid(1).String(), map[string]any{
		"from_person_id": alex.ID.String(),
		"to_person_id":   sam.ID.String(),
		"currency":       "USD",
		"amount_minor":   5000,
		"date":           "2026-11-20",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(expensetransport.NewExpense(samplePayment()), body))
}

func TestUpdatePaymentNotPayment(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().UpdatePayment(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, domainexpense.ErrNotPayment)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/payments/"+uid(1).String(), map[string]any{
		"from_person_id": alex.ID.String(),
		"to_person_id":   sam.ID.String(),
		"currency":       "USD",
		"amount_minor":   5000,
		"date":           "2026-11-20",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "this entry is not a payment",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestUpdatePaymentNotFound(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().UpdatePayment(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, fmt.Errorf("update payment: %w", domainexpense.ErrExpenseNotFound))

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/payments/"+uid(1).String(), map[string]any{
		"from_person_id": alex.ID.String(),
		"to_person_id":   sam.ID.String(),
		"currency":       "USD",
		"amount_minor":   5000,
		"date":           "2026-11-20",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "payment not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestUpdateDeletedPaymentConflict(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := paymentsapi.NewPaymentServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().UpdatePayment(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, fmt.Errorf("update payment: %w", domainexpense.ErrExpenseDeleted))

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPut, "/v1/payments/"+uid(1).String(), map[string]any{
		"from_person_id": alex.ID.String(),
		"to_person_id":   sam.ID.String(),
		"currency":       "USD",
		"amount_minor":   5000,
		"date":           "2026-11-20",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "this expense is deleted; restore it first",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}
