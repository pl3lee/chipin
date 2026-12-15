// Package balances serves the balance dashboard, per-group positions, friend
// balance explanations and settle up suggestions.
package balances

import (
	"context"
	"errors"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

type Service interface {
	GetBalances(ctx context.Context, input balanceservice.BalancesInput) (balanceservice.BalancesOutput, error)
	GetGroupBalances(ctx context.Context, input balanceservice.GroupBalancesInput) (balanceservice.GroupBalancesOutput, error)
	GetFriendBalance(ctx context.Context, input balanceservice.FriendBalanceInput) (balanceservice.FriendBalanceOutput, error)
	GetSettleUp(ctx context.Context, input balanceservice.SettleUpInput) (balanceservice.SettleUpOutput, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type ListBalancesInput struct {
	Authorization string `header:"Authorization"`
}

type ListBalancesOutput struct {
	Body BalancesResponseBody
}

type GroupBalancesInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	Simplify      string `query:"simplify" enum:"true,false"`
}

type GroupBalancesOutput struct {
	Body GroupBalancesResponseBody
}

type FriendBalanceInput struct {
	Authorization string `header:"Authorization"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
}

type FriendBalanceOutput struct {
	Body FriendBalanceResponseBody
}

type SettleUpInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `query:"group_id" apicheck:"omitempty,uuid"`
	PersonID      string `query:"person_id" apicheck:"omitempty,uuid"`
}

type SettleUpOutput struct {
	Body SettleUpResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}

	moneyBody := map[string]any{"currency": "USD", "amount_minor": 4210}
	convertedMoney := map[string]any{"currency": "USD", "amount_minor": 4210, "rates_date": "2026-11-19"}
	person := map[string]any{
		"id":             sharedapi.ExampleUserID,
		"name":           "Sam Chen",
		"email":          "sam@example.com",
		"avatar_url":     "",
		"is_placeholder": false,
	}
	huma.Get(api, "/v1/balances", h.listBalances, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{
			"totals": []any{map[string]any{
				"currency": "USD", "owed_to_me_minor": 4210, "i_owe_minor": 0, "net_minor": 4210,
			}},
			"converted": map[string]any{
				"currency": "USD", "owed_to_me_minor": 4210, "i_owe_minor": 0, "net_minor": 4210, "rates_date": "2026-11-19",
			},
			"friends": []any{map[string]any{"person": person, "balances": []any{moneyBody}, "converted": convertedMoney}},
			"groups":  []any{map[string]any{"group_id": sharedapi.ExampleUserID, "balances": []any{moneyBody}, "converted": convertedMoney}},
		},
	}))
	huma.Get(api, "/v1/groups/{groupId}/balances", h.groupBalances, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Response: map[string]any{
			"members": []any{map[string]any{"person": person, "balances": []any{moneyBody}, "converted": convertedMoney}},
			"debts": []any{map[string]any{
				"from": person, "to": person, "currency": "USD", "amount_minor": 4210,
			}},
			"simplified": true,
		},
	}))
	huma.Get(api, "/v1/friends/{personId}/balance", h.friendBalance, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"personId": sharedapi.ExampleUserID},
		Response: map[string]any{
			"person":   person,
			"balances": []any{moneyBody},
			"groups": []any{map[string]any{
				"group_id": sharedapi.ExampleUserID, "group_name": "Lisbon trip", "balances": []any{moneyBody}, "converted": convertedMoney,
			}},
			"converted": convertedMoney,
			"direct":    []any{moneyBody},
		},
	}))
	huma.Get(api, "/v1/settle-up", h.settleUp, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{
			"suggestions": []any{map[string]any{
				"from": person, "to": person, "currency": "USD", "amount_minor": 4210, "group_id": sharedapi.ExampleUserID,
			}},
		},
	}))
}

func (h Handler) listBalances(ctx context.Context, input *ListBalancesInput) (*ListBalancesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	result, balanceErr := h.service.GetBalances(ctx, balanceservice.BalancesInput{
		Me:              authenticated.User.ID,
		DefaultCurrency: money.Currency(authenticated.User.NormalizedDefaultCurrency()),
	})
	if balanceErr != nil {
		return nil, mapError(ctx, balanceErr)
	}

	return &ListBalancesOutput{Body: newBalancesResponseBody(result)}, nil
}

func (h Handler) groupBalances(ctx context.Context, input *GroupBalancesInput) (*GroupBalancesOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	groupID, parseErr := parseUUID(input.GroupID, "group id")
	if parseErr != nil {
		return nil, parseErr
	}
	simplify, simplifyErr := optionalSimplify(input.Simplify)
	if simplifyErr != nil {
		return nil, simplifyErr
	}

	result, balanceErr := h.service.GetGroupBalances(ctx, balanceservice.GroupBalancesInput{
		GroupID:         groupID,
		ViewerID:        authenticated.User.ID,
		DefaultCurrency: money.Currency(authenticated.User.NormalizedDefaultCurrency()),
		SimplifyDebts:   simplify,
	})
	if balanceErr != nil {
		return nil, mapError(ctx, balanceErr)
	}

	return &GroupBalancesOutput{Body: newGroupBalancesResponseBody(result)}, nil
}

func (h Handler) friendBalance(ctx context.Context, input *FriendBalanceInput) (*FriendBalanceOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	personID, parseErr := parseUUID(input.PersonID, "person id")
	if parseErr != nil {
		return nil, parseErr
	}

	result, balanceErr := h.service.GetFriendBalance(ctx, balanceservice.FriendBalanceInput{
		Me:              authenticated.User.ID,
		Other:           personID,
		DefaultCurrency: money.Currency(authenticated.User.NormalizedDefaultCurrency()),
	})
	if balanceErr != nil {
		return nil, mapError(ctx, balanceErr)
	}

	return &FriendBalanceOutput{Body: newFriendBalanceResponseBody(result)}, nil
}

func (h Handler) settleUp(ctx context.Context, input *SettleUpInput) (*SettleUpOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	groupID, groupErr := optionalUUID(input.GroupID, "group_id")
	if groupErr != nil {
		return nil, groupErr
	}
	personID, personErr := optionalUUID(input.PersonID, "person_id")
	if personErr != nil {
		return nil, personErr
	}

	result, settleErr := h.service.GetSettleUp(ctx, balanceservice.SettleUpInput{
		Me:       authenticated.User.ID,
		GroupID:  groupID,
		PersonID: personID,
	})
	if settleErr != nil {
		return nil, mapError(ctx, settleErr)
	}

	return &SettleUpOutput{Body: newSettleUpResponseBody(result)}, nil
}

func optionalSimplify(value string) (*bool, error) {
	switch value {
	case "":
		return nil, nil
	case "true":
		simplify := true
		return &simplify, nil
	case "false":
		simplify := false
		return &simplify, nil
	default:
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "simplify must be true or false")
	}
}

func parseUUID(value string, field string) (uuid.UUID, error) {
	parsed, err := uuid.Parse(value)
	if err != nil {
		return uuid.Nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, field+" must be a UUID")
	}
	return parsed, nil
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
