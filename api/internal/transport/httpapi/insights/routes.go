// Package insights serves the personal spending summary and one group's totals.
package insights

import (
	"context"
	"errors"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	insightservice "github.com/pl3lee/chipin/api/internal/service/insights"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

const dateLayout = "2006-01-02"

type Service interface {
	GetInsights(ctx context.Context, input insightservice.InsightsInput) (insightservice.InsightsOutput, error)
	GetGroupTotals(ctx context.Context, input insightservice.GroupTotalsInput) (insightservice.GroupTotalsOutput, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type GetInsightsInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `query:"group_id"`
	DateFrom      string `query:"date_from"`
	DateTo        string `query:"date_to"`
}

type GetInsightsOutput struct {
	Body InsightsResponseBody
}

type GroupTotalsInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	DateFrom      string `query:"date_from"`
	DateTo        string `query:"date_to"`
}

type GroupTotalsOutput struct {
	Body GroupTotalsResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}

	person := map[string]any{
		"id":             sharedapi.ExampleUserID,
		"name":           "Sam Chen",
		"email":          "sam@example.com",
		"avatar_url":     "",
		"is_placeholder": false,
	}
	huma.Get(api, "/v1/insights", h.getInsights, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"date_from": "2025-12-01", "date_to": "2026-11-19"},
		Response: map[string]any{
			"currency":            "USD",
			"approximate":         true,
			"left_out_currencies": []any{},
			"my_share_minor":      4210,
			"paid_minor":          8420,
			"by_category":         []any{map[string]any{"category": "dining", "amount_minor": 4210}},
			"by_month":            []any{map[string]any{"month": "2026-11", "my_share_minor": 4210, "paid_minor": 8420}},
			"top_expenses":        []any{},
		},
	}))
	huma.Get(api, "/v1/groups/{groupId}/totals", h.groupTotals, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID, "date_from": "2025-12-01", "date_to": "2026-11-19"},
		Response: map[string]any{
			"totals": []any{map[string]any{
				"currency":    "USD",
				"spent_minor": 8420,
				"members": []any{map[string]any{
					"person": person, "paid_minor": 8420, "share_minor": 4210,
				}},
			}},
		},
	}))
}

func (h Handler) getInsights(ctx context.Context, input *GetInsightsInput) (*GetInsightsOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	groupID, groupErr := optionalUUID(input.GroupID, "group_id")
	if groupErr != nil {
		return nil, groupErr
	}
	dateFrom, fromErr := optionalDate(input.DateFrom, "date_from")
	if fromErr != nil {
		return nil, fromErr
	}
	dateTo, toErr := optionalDate(input.DateTo, "date_to")
	if toErr != nil {
		return nil, toErr
	}
	if rangeErr := validateRange(dateFrom, dateTo); rangeErr != nil {
		return nil, rangeErr
	}

	result, insightsErr := h.service.GetInsights(ctx, insightservice.InsightsInput{
		Me:              authenticated.User.ID,
		DefaultCurrency: money.Currency(authenticated.User.NormalizedDefaultCurrency()),
		GroupID:         groupID,
		DateFrom:        dateFrom,
		DateTo:          dateTo,
	})
	if insightsErr != nil {
		return nil, mapError(ctx, insightsErr)
	}

	return &GetInsightsOutput{Body: newInsightsResponseBody(result)}, nil
}

func (h Handler) groupTotals(ctx context.Context, input *GroupTotalsInput) (*GroupTotalsOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	groupID, groupErr := optionalUUID(input.GroupID, "group id")
	if groupErr != nil {
		return nil, groupErr
	}
	dateFrom, fromErr := optionalDate(input.DateFrom, "date_from")
	if fromErr != nil {
		return nil, fromErr
	}
	dateTo, toErr := optionalDate(input.DateTo, "date_to")
	if toErr != nil {
		return nil, toErr
	}
	if rangeErr := validateRange(dateFrom, dateTo); rangeErr != nil {
		return nil, rangeErr
	}

	result, totalsErr := h.service.GetGroupTotals(ctx, insightservice.GroupTotalsInput{
		ViewerID: authenticated.User.ID,
		GroupID:  groupID,
		DateFrom: dateFrom,
		DateTo:   dateTo,
	})
	if totalsErr != nil {
		return nil, mapError(ctx, totalsErr)
	}

	return &GroupTotalsOutput{Body: newGroupTotalsResponseBody(result)}, nil
}

func optionalUUID(value string, field string) (uuid.UUID, error) {
	if value == "" {
		return uuid.Nil, nil
	}
	parsed, err := uuid.Parse(value)
	if err != nil {
		return uuid.Nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, field+" must be a UUID")
	}
	return parsed, nil
}

func optionalDate(value string, field string) (time.Time, error) {
	if value == "" {
		return time.Time{}, nil
	}
	parsed, err := time.Parse(dateLayout, value)
	if err != nil {
		return time.Time{}, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, field+" must be a date in YYYY-MM-DD")
	}
	return parsed, nil
}

func validateRange(dateFrom, dateTo time.Time) error {
	if !dateFrom.IsZero() && !dateTo.IsZero() && dateFrom.After(dateTo) {
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "date_from must not be after date_to")
	}
	return nil
}

func mapError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domaingroup.ErrGroupNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
