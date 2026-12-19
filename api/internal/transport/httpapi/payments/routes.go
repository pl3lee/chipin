package payments

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type PaymentService interface {
	CreatePayment(ctx context.Context, input expenseservice.CreatePaymentInput) (domainexpense.Expense, error)
	UpdatePayment(ctx context.Context, input expenseservice.UpdatePaymentInput) (domainexpense.Expense, error)
}

type Handler struct {
	authService    sharedapi.AuthService
	paymentService PaymentService
}

type PaymentBody struct {
	GroupID      *string `json:"group_id,omitempty"`
	FromPersonID string  `json:"from_person_id"`
	ToPersonID   string  `json:"to_person_id"`
	Currency     string  `json:"currency"`
	AmountMinor  int64   `json:"amount_minor"`
	Date         string  `json:"date"`
	Notes        string  `json:"notes,omitempty"`
}

type CreatePaymentInput struct {
	Authorization string `header:"Authorization"`
	Body          PaymentBody
}

type CreatePaymentOutput struct {
	Body expensetransport.Expense
}

type UpdatePaymentInput struct {
	Authorization string `header:"Authorization"`
	ExpenseID     string `path:"expenseId" apicheck:"required,uuid_not_nil"`
	Body          PaymentBody
}

type UpdatePaymentOutput struct {
	Body expensetransport.Expense
}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService, paymentService PaymentService) {
	h := Handler{authService: authService, paymentService: paymentService}
	huma.Post(api, "/v1/payments", h.createPayment, func(operation *huma.Operation) {
		operation.DefaultStatus = 201
	})
	huma.Put(api, "/v1/payments/{expenseId}", h.updatePayment)
}

func (h Handler) createPayment(ctx context.Context, input *CreatePaymentInput) (*CreatePaymentOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	payment, parseErr := input.Body.toDomain()
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}
	created, createErr := h.paymentService.CreatePayment(ctx, expenseservice.CreatePaymentInput{
		Actor:    authenticated.User,
		ViaAgent: authenticated.ViaAgent(),
		Payment:  payment,
	})
	if createErr != nil {
		return nil, paymentError(ctx, createErr)
	}

	return &CreatePaymentOutput{Body: expensetransport.NewExpense(created)}, nil
}

func (h Handler) updatePayment(ctx context.Context, input *UpdatePaymentInput) (*UpdatePaymentOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	expenseID, parseErr := expensetransport.ExpenseID(input.ExpenseID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "payment not found")
	}
	payment, bodyErr := input.Body.toDomain()
	if bodyErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, bodyErr.Error())
	}
	updated, updateErr := h.paymentService.UpdatePayment(ctx, expenseservice.UpdatePaymentInput{
		Actor:     authenticated.User,
		ViaAgent:  authenticated.ViaAgent(),
		ExpenseID: expenseID,
		Payment:   payment,
	})
	if updateErr != nil {
		return nil, paymentError(ctx, updateErr)
	}

	return &UpdatePaymentOutput{Body: expensetransport.NewExpense(updated)}, nil
}

func (b PaymentBody) toDomain() (domainexpense.PaymentInput, error) {
	fromPersonID, err := uuid.Parse(b.FromPersonID)
	if err != nil {
		return domainexpense.PaymentInput{}, fmt.Errorf("from_person_id must be a uuid")
	}
	toPersonID, err := uuid.Parse(b.ToPersonID)
	if err != nil {
		return domainexpense.PaymentInput{}, fmt.Errorf("to_person_id must be a uuid")
	}
	var groupID uuid.UUID
	if b.GroupID != nil && *b.GroupID != "" {
		groupID, err = uuid.Parse(*b.GroupID)
		if err != nil {
			return domainexpense.PaymentInput{}, fmt.Errorf("group_id must be a uuid")
		}
	}
	date, err := time.Parse(time.DateOnly, b.Date)
	if err != nil {
		return domainexpense.PaymentInput{}, fmt.Errorf("date must be a date in YYYY-MM-DD")
	}
	currency, err := domainmoney.ParseCurrency(b.Currency)
	if err != nil {
		return domainexpense.PaymentInput{}, fmt.Errorf("currency must be a three-letter currency code")
	}

	return domainexpense.PaymentInput{
		GroupID:      groupID,
		FromPersonID: fromPersonID,
		ToPersonID:   toPersonID,
		Currency:     currency,
		AmountMinor:  b.AmountMinor,
		Date:         date,
		Notes:        b.Notes,
	}, nil
}

func paymentError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainexpense.ErrExpenseNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "payment not found")
	case errors.Is(err, domainexpense.ErrExpenseDeleted):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, "this expense is deleted; restore it first")
	case errors.Is(err, domainexpense.ErrGroupNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domainexpense.ErrPersonNotInGroup):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	case errors.Is(err, domainexpense.ErrNotInvolved):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "you must be the sender or the receiver of a direct payment")
	case errors.Is(err, domainexpense.ErrPersonNotFound):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a person in this payment no longer exists")
	case errors.Is(err, domainexpense.ErrNotPayment):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "this entry is not a payment")
	case errors.Is(err, domainexpense.ErrSelfPayment):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a payment needs two different people")
	case errors.Is(err, domainexpense.ErrPaymentRepeat):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a payment cannot repeat")
	case errors.Is(err, domainexpense.ErrInvalidSplit):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, ruleDetail(err))
	case errors.Is(err, domainexpense.ErrInvalidPerson),
		errors.Is(err, domainexpense.ErrInvalidCurrency),
		errors.Is(err, domainexpense.ErrInvalidTotal),
		errors.Is(err, domainexpense.ErrInvalidDate),
		errors.Is(err, domainexpense.ErrInvalidDescription),
		errors.Is(err, domainexpense.ErrInvalidCategory),
		errors.Is(err, domainexpense.ErrInvalidRepeat),
		errors.Is(err, domainexpense.ErrInvalidPayers),
		errors.Is(err, domainexpense.ErrInvalidKind),
		errors.Is(err, domainexpense.ErrInvalidItem):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	default:
		return sharedapi.InternalError(ctx, err)
	}
}

func ruleDetail(err error) string {
	message := err.Error()
	prefix := domainexpense.ErrInvalidSplit.Error() + ": "
	if strings.HasPrefix(message, prefix) {
		return strings.TrimPrefix(message, prefix)
	}

	return message
}
