// Package conversions serves previewing, recording, reading and undoing a move
// of balances into one currency.
package conversions

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	Preview(ctx context.Context, input conversionservice.Input) (conversionservice.PreviewOutput, error)
	Create(ctx context.Context, input conversionservice.Input) (conversionservice.Conversion, error)
	Get(ctx context.Context, input conversionservice.GetInput) (conversionservice.Conversion, error)
	Delete(ctx context.Context, input conversionservice.DeleteInput) (conversionservice.Conversion, error)
	Restore(ctx context.Context, input conversionservice.DeleteInput) (conversionservice.Conversion, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type ConversionMoney struct {
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amount_minor"`
}

type LegBody struct {
	Person persontransport.Person `json:"person"`
	From   []ConversionMoney      `json:"from"`
	To     ConversionMoney        `json:"to"`
}

type ConversionRate struct {
	Currency string `json:"currency"`
	Rate     string `json:"rate"`
	Date     string `json:"date,omitempty"`
}

type PreviewResponseBody struct {
	Currency  string           `json:"currency"`
	RatesDate string           `json:"rates_date"`
	Rates     []ConversionRate `json:"rates"`
	Legs      []LegBody        `json:"legs"`
}

type ConversionResponseBody struct {
	ID        string                 `json:"id"`
	Scope     string                 `json:"scope"`
	GroupID   *string                `json:"group_id"`
	Currency  string                 `json:"currency"`
	RatesDate string                 `json:"rates_date"`
	CreatedBy persontransport.Person `json:"created_by"`
	CreatedAt string                 `json:"created_at"`
	DeletedAt *string                `json:"deleted_at"`
	Rates     []ConversionRate       `json:"rates"`
	Legs      []LegBody              `json:"legs"`
}

type ConvertBody struct {
	GroupID  *string `json:"group_id,omitempty"`
	PersonID *string `json:"person_id,omitempty"`
	Currency string  `json:"currency"`
	Date     string  `json:"date,omitempty"`
}

type PreviewConversionInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `query:"group_id" apicheck:"omitempty,uuid"`
	PersonID      string `query:"person_id" apicheck:"omitempty,uuid"`
	Currency      string `query:"currency"`
}

type PreviewConversionOutput struct {
	Body PreviewResponseBody
}

type CreateConversionInput struct {
	Authorization string `header:"Authorization"`
	Body          ConvertBody
}

type CreateConversionOutput struct {
	Body ConversionResponseBody
}

type GetConversionInput struct {
	Authorization string `header:"Authorization"`
	ConversionID  string `path:"conversionId" apicheck:"required,uuid_not_nil"`
}

type GetConversionOutput struct {
	Body ConversionResponseBody
}

type DeleteConversionInput struct {
	Authorization string `header:"Authorization"`
	ConversionID  string `path:"conversionId" apicheck:"required,uuid_not_nil"`
}

type DeleteConversionOutput struct{}

type RestoreConversionInput struct {
	Authorization string `header:"Authorization"`
	ConversionID  string `path:"conversionId" apicheck:"required,uuid_not_nil"`
}

type RestoreConversionOutput struct {
	Body ConversionResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}
	huma.Get(api, "/v1/conversions/preview", h.previewConversion, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"group_id": "019d37b7-0001-7aaa-8aaa-000000000002", "currency": "CAD"},
		Response:   conversionExample(),
	}))
	huma.Post(api, "/v1/conversions", h.createConversion, func(operation *huma.Operation) {
		operation.DefaultStatus = 201
	}, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: exampleConversion(),
	}))
	huma.Get(api, "/v1/conversions/{conversionId}", h.getConversion)
	huma.Delete(api, "/v1/conversions/{conversionId}", h.deleteConversion)
	huma.Post(api, "/v1/conversions/{conversionId}/restore", h.restoreConversion)
}

func (h Handler) previewConversion(ctx context.Context, input *PreviewConversionInput) (*PreviewConversionOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	groupID, personID, scopeErr := parseScope(input.GroupID, input.PersonID)
	if scopeErr != nil {
		return nil, scopeErr
	}
	currency, currencyErr := parseCurrency(input.Currency)
	if currencyErr != nil {
		return nil, currencyErr
	}
	result, previewErr := h.service.Preview(ctx, conversionservice.Input{
		Actor:    authenticated.User,
		GroupID:  groupID,
		PersonID: personID,
		Currency: currency,
	})
	if previewErr != nil {
		return nil, mapError(ctx, previewErr)
	}

	return &PreviewConversionOutput{Body: newPreviewResponseBody(result)}, nil
}

func (h Handler) createConversion(ctx context.Context, input *CreateConversionInput) (*CreateConversionOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	groupID, personID, scopeErr := parseScope(optional(input.Body.GroupID), optional(input.Body.PersonID))
	if scopeErr != nil {
		return nil, scopeErr
	}
	currency, currencyErr := parseCurrency(input.Body.Currency)
	if currencyErr != nil {
		return nil, currencyErr
	}
	date, dateErr := parseDate(input.Body.Date)
	if dateErr != nil {
		return nil, dateErr
	}
	created, createErr := h.service.Create(ctx, conversionservice.Input{
		Actor:    authenticated.User,
		ViaAgent: authenticated.ViaAgent(),
		GroupID:  groupID,
		PersonID: personID,
		Currency: currency,
		Date:     date,
	})
	if createErr != nil {
		return nil, mapError(ctx, createErr)
	}

	return &CreateConversionOutput{Body: newConversionResponseBody(created)}, nil
}

func (h Handler) getConversion(ctx context.Context, input *GetConversionInput) (*GetConversionOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	conversionID, parseErr := parseUUID(input.ConversionID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "conversion not found")
	}
	found, getErr := h.service.Get(ctx, conversionservice.GetInput{Actor: authenticated.User, ConversionID: conversionID})
	if getErr != nil {
		return nil, mapError(ctx, getErr)
	}

	return &GetConversionOutput{Body: newConversionResponseBody(found)}, nil
}

func (h Handler) deleteConversion(ctx context.Context, input *DeleteConversionInput) (*DeleteConversionOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	conversionID, parseErr := parseUUID(input.ConversionID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "conversion not found")
	}
	if _, deleteErr := h.service.Delete(ctx, conversionservice.DeleteInput{
		Actor:        authenticated.User,
		ViaAgent:     authenticated.ViaAgent(),
		ConversionID: conversionID,
	}); deleteErr != nil {
		return nil, mapError(ctx, deleteErr)
	}

	return &DeleteConversionOutput{}, nil
}

func (h Handler) restoreConversion(ctx context.Context, input *RestoreConversionInput) (*RestoreConversionOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if validateErr := sharedapi.ValidateStruct(input); validateErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, validateErr.Error())
	}
	conversionID, parseErr := parseUUID(input.ConversionID)
	if parseErr != nil {
		return nil, sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "conversion not found")
	}
	restored, restoreErr := h.service.Restore(ctx, conversionservice.DeleteInput{
		Actor:        authenticated.User,
		ViaAgent:     authenticated.ViaAgent(),
		ConversionID: conversionID,
	})
	if restoreErr != nil {
		return nil, mapError(ctx, restoreErr)
	}

	return &RestoreConversionOutput{Body: newConversionResponseBody(restored)}, nil
}

func newPreviewResponseBody(result conversionservice.PreviewOutput) PreviewResponseBody {
	return PreviewResponseBody{
		Currency:  result.Currency.String(),
		RatesDate: result.RatesDate,
		Rates:     newRateBodies(result.Rates),
		Legs:      newLegBodies(result.Legs),
	}
}

func newConversionResponseBody(conversion conversionservice.Conversion) ConversionResponseBody {
	body := ConversionResponseBody{
		ID:        conversion.ID.String(),
		Scope:     string(conversion.Scope),
		Currency:  conversion.Currency.String(),
		RatesDate: conversion.RatesDate,
		CreatedBy: persontransport.New(conversion.CreatedBy),
		CreatedAt: conversion.CreatedAt.UTC().Format(time.RFC3339),
		Rates:     newRateBodies(conversion.Rates),
		Legs:      newLegBodies(conversion.Legs),
	}
	if conversion.GroupID != uuid.Nil {
		groupID := conversion.GroupID.String()
		body.GroupID = &groupID
	}
	if !conversion.DeletedAt.IsZero() {
		deletedAt := conversion.DeletedAt.UTC().Format(time.RFC3339)
		body.DeletedAt = &deletedAt
	}

	return body
}

func newRateBodies(rates []conversionservice.Rate) []ConversionRate {
	bodies := make([]ConversionRate, 0, len(rates))
	for _, rate := range rates {
		bodies = append(bodies, ConversionRate{Currency: rate.Currency.String(), Rate: rate.Rate, Date: rate.Date})
	}

	return bodies
}

func newLegBodies(legs []conversionservice.Leg) []LegBody {
	bodies := make([]LegBody, 0, len(legs))
	for _, leg := range legs {
		from := make([]ConversionMoney, 0, len(leg.From))
		for _, amount := range leg.From {
			from = append(from, ConversionMoney{Currency: amount.Currency.String(), AmountMinor: amount.AmountMinor})
		}
		bodies = append(bodies, LegBody{
			Person: persontransport.New(leg.Person),
			From:   from,
			To:     ConversionMoney{Currency: leg.To.Currency.String(), AmountMinor: leg.To.AmountMinor},
		})
	}

	return bodies
}

func parseScope(groupID, personID string) (uuid.UUID, uuid.UUID, error) {
	group, groupErr := optionalUUID(groupID)
	if groupErr != nil {
		return uuid.Nil, uuid.Nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group_id must be a UUID")
	}
	person, personErr := optionalUUID(personID)
	if personErr != nil {
		return uuid.Nil, uuid.Nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person_id must be a UUID")
	}
	if (group == uuid.Nil) == (person == uuid.Nil) {
		return uuid.Nil, uuid.Nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a conversion needs exactly one of group_id or person_id")
	}

	return group, person, nil
}

func parseCurrency(raw string) (money.Currency, error) {
	currency, err := money.ParseCurrency(raw)
	if err != nil {
		return "", sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, "currency must be a three-letter ISO 4217 currency code")
	}

	return currency, nil
}

func parseDate(raw string) (time.Time, error) {
	if raw == "" {
		return time.Time{}, nil
	}
	date, err := time.Parse(time.DateOnly, raw)
	if err != nil {
		return time.Time{}, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "date must be a date in YYYY-MM-DD")
	}

	return date, nil
}

func optionalUUID(raw string) (uuid.UUID, error) {
	if raw == "" {
		return uuid.Nil, nil
	}

	return uuid.Parse(raw)
}

func parseUUID(raw string) (uuid.UUID, error) {
	id, err := uuid.Parse(raw)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, errors.New("invalid conversion id")
	}

	return id, nil
}

func optional(raw *string) string {
	if raw == nil {
		return ""
	}

	return *raw
}

func mapError(ctx context.Context, err error) error {
	var noRate domainfx.NoRateError
	switch {
	case errors.Is(err, domainconversion.ErrConversionNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "conversion not found")
	case errors.Is(err, domaingroup.ErrGroupNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	case errors.Is(err, domainconversion.ErrConversionDeleted):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, "this conversion is deleted; restore it first")
	case errors.Is(err, domainconversion.ErrNothingToConvert):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "nothing to convert: every balance in this scope is already in the target currency")
	case errors.As(err, &noRate):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, fmt.Sprintf("ChipIn has no exchange rate for %s, so it cannot convert these balances.", noRate.Currency))
	case errors.Is(err, domainfx.ErrRateNotFound):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, "ChipIn has no exchange rate for one of these currencies, so it cannot convert these balances.")
	case errors.Is(err, domainconversion.ErrRatesUnavailable),
		errors.Is(err, domainfx.ErrRatesUnavailable),
		errors.Is(err, domainfx.ErrInvalidRate):
		return sharedapi.ServiceUnavailable(sharedapi.ErrorKeyRatesUnavailable, "Exchange rates are unavailable right now. Try again later.")
	case errors.Is(err, domainconversion.ErrInvalidTarget):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, "currency must be a three-letter ISO 4217 currency code")
	case errors.Is(err, domainconversion.ErrInvalidScope):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a conversion needs exactly one of group_id or person_id")
	case errors.Is(err, domainconversion.ErrInvalidDate):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "date must be within one day of the server's UTC date")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}

func conversionExample() map[string]any {
	return map[string]any{
		"currency":   "CAD",
		"rates_date": "2026-11-19",
		"rates":      exampleRates(),
		"legs":       exampleLegs(),
	}
}

func exampleRates() []any {
	return []any{map[string]any{"currency": "USD", "rate": "1.35", "date": "2026-11-19"}}
}

func exampleConversion() map[string]any {
	body := map[string]any{
		"id":         "019d37b7-0009-7aaa-8aaa-000000000090",
		"scope":      "group",
		"group_id":   sharedapi.ExampleUserID,
		"currency":   "CAD",
		"rates_date": "2026-11-19",
		"created_by": map[string]any{
			"id": sharedapi.ExampleUserID, "name": "Sam Chen", "email": "sam@example.com", "avatar_url": "", "is_placeholder": false,
		},
		"created_at": "2026-11-20T10:00:00Z",
		"deleted_at": nil,
		"rates":      exampleRates(),
		"legs":       exampleLegs(),
	}

	return body
}

func exampleLegs() []any {
	person := map[string]any{
		"id": sharedapi.ExampleUserID, "name": "Sam Chen", "email": "sam@example.com", "avatar_url": "", "is_placeholder": false,
	}

	return []any{map[string]any{
		"person": person,
		"from":   []any{map[string]any{"currency": "USD", "amount_minor": 4210}},
		"to":     map[string]any{"currency": "CAD", "amount_minor": 5684},
	}}
}
