package balances_test

import (
	"fmt"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	balancesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/balances"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID    = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID   = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	groupID = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
)

func newBalancesHandler(t *testing.T, service balancesapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		balancesapi.RegisterRoutes(api, service, authService)
	})
}

func authenticate(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: meID, Name: "Alex Rivera", DefaultCurrency: "EUR"},
	}, nil)

	return authSvc
}

func member(id uuid.UUID, name string) domainuser.User {
	return domainuser.User{ID: id, Name: name, HasIdentity: true}
}

func person(id uuid.UUID, name string) persontransport.Person {
	return persontransport.Person{ID: id.String(), Name: name, IsPlaceholder: false}
}

func TestBalancesRoutes_ListBalances(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetBalances(mock.Anything, balanceservice.BalancesInput{
		Me:              meID,
		DefaultCurrency: money.Currency("EUR"),
	}).Return(balanceservice.BalancesOutput{
		Totals: []balanceservice.CurrencyTotal{
			{Currency: "USD", OwedToMeMinor: 4210, IOweMinor: 1000, NetMinor: 3210},
		},
		Converted: &balanceservice.ConvertedTotal{
			Currency: "EUR", OwedToMeMinor: 3900, IOweMinor: 0, NetMinor: 3900, RatesDate: "2026-11-19",
		},
		Friends: []balanceservice.PersonBalances{
			{Person: member(beaID, "Bea"), Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}}},
		},
		Groups: []balanceservice.GroupPosition{
			{GroupID: groupID, Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}}},
		},
	}, nil)

	handler := newBalancesHandler(t, service, authSvc)

	var body balancesapi.BalancesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/balances", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.BalancesResponseBody{
		Totals: []balancesapi.CurrencyTotalBody{
			{Currency: "USD", OwedToMeMinor: 4210, IOweMinor: 1000, NetMinor: 3210},
		},
		Converted: &balancesapi.ConvertedTotalBody{
			Currency: "EUR", OwedToMeMinor: 3900, IOweMinor: 0, NetMinor: 3900, RatesDate: "2026-11-19",
		},
		Friends: []balancesapi.FriendBalanceBody{
			{Person: person(beaID, "Bea"), Balances: []balancesapi.MoneyBody{{Currency: "USD", AmountMinor: 4210}}},
		},
		Groups: []balancesapi.GroupBalanceBody{
			{GroupID: groupID.String(), Balances: []balancesapi.MoneyBody{{Currency: "USD", AmountMinor: 4210}}},
		},
	}, body))
}

func TestBalancesRoutes_ListBalancesWithoutConverted(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetBalances(mock.Anything, mock.Anything).Return(balanceservice.BalancesOutput{
		Totals:  []balanceservice.CurrencyTotal{},
		Friends: []balanceservice.PersonBalances{},
		Groups:  []balanceservice.GroupPosition{},
	}, nil)

	handler := newBalancesHandler(t, service, authSvc)

	var body balancesapi.BalancesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/balances", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.BalancesResponseBody{
		Totals:  []balancesapi.CurrencyTotalBody{},
		Friends: []balancesapi.FriendBalanceBody{},
		Groups:  []balancesapi.GroupBalanceBody{},
	}, body))
}

func TestBalancesRoutes_GroupBalances(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{
		GroupID:         groupID,
		ViewerID:        meID,
		DefaultCurrency: "EUR",
	}).Return(balanceservice.GroupBalancesOutput{
		Members: []balanceservice.MemberBalances{
			{Person: member(meID, "Alex"), Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}}},
		},
		Debts: []balanceservice.Debt{
			{
				From:        member(beaID, "Bea"),
				To:          member(meID, "Alex"),
				Currency:    "USD",
				AmountMinor: 4210,
			},
		},
		Simplified: true,
	}, nil)

	handler := newBalancesHandler(t, service, authSvc)

	var body balancesapi.GroupBalancesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/balances", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.GroupBalancesResponseBody{
		Members: []balancesapi.MemberBalancesBody{
			{Person: person(meID, "Alex"), Balances: []balancesapi.MoneyBody{{Currency: "USD", AmountMinor: 4210}}},
		},
		Debts: []balancesapi.DebtBody{
			{From: person(beaID, "Bea"), To: person(meID, "Alex"), Currency: "USD", AmountMinor: 4210},
		},
		Simplified: true,
	}, body))
}

func TestBalancesRoutes_GroupBalancesPassesSimplifyQuery(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetGroupBalances(mock.Anything, mock.MatchedBy(func(input balanceservice.GroupBalancesInput) bool {
		return input.SimplifyDebts != nil && !*input.SimplifyDebts && input.GroupID == groupID && input.ViewerID == meID
	})).Return(balanceservice.GroupBalancesOutput{
		Members:    []balanceservice.MemberBalances{},
		Debts:      []balanceservice.Debt{},
		Simplified: false,
	}, nil)

	handler := newBalancesHandler(t, service, authSvc)

	var body balancesapi.GroupBalancesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/balances?simplify=false", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.GroupBalancesResponseBody{
		Members:    []balancesapi.MemberBalancesBody{},
		Debts:      []balancesapi.DebtBody{},
		Simplified: false,
	}, body))
}

func TestBalancesRoutes_GroupBalancesRejectsBadSimplifyValue(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	service := balancesapi.NewServiceMock(t)
	handler := newBalancesHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/balances?simplify=yes", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "validation failed",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestBalancesRoutes_GroupBalancesHidesUnknownGroups(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetGroupBalances(mock.Anything, mock.Anything).Return(balanceservice.GroupBalancesOutput{}, fmt.Errorf("get group: %w", domaingroup.ErrGroupNotFound))

	handler := newBalancesHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/balances", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "group not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestBalancesRoutes_FriendBalance(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{
		Me:              meID,
		Other:           beaID,
		DefaultCurrency: "EUR",
	}).Return(balanceservice.FriendBalanceOutput{
		Person:   member(beaID, "Bea"),
		Balances: []money.Money{{Currency: "USD", AmountMinor: 1500}},
		Groups: []balanceservice.GroupBalanceLine{
			{GroupID: groupID, GroupName: "Flat", Balances: []money.Money{{Currency: "USD", AmountMinor: 2500}}},
		},
		Direct: []money.Money{{Currency: "USD", AmountMinor: -1000}},
	}, nil)

	handler := newBalancesHandler(t, service, authSvc)

	var body balancesapi.FriendBalanceResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/friends/"+beaID.String()+"/balance", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(balancesapi.FriendBalanceResponseBody{
		Person:   person(beaID, "Bea"),
		Balances: []balancesapi.MoneyBody{{Currency: "USD", AmountMinor: 1500}},
		Groups: []balancesapi.GroupBalanceLineBody{
			{GroupID: groupID.String(), GroupName: "Flat", Balances: []balancesapi.MoneyBody{{Currency: "USD", AmountMinor: 2500}}},
		},
		Direct: []balancesapi.MoneyBody{{Currency: "USD", AmountMinor: -1000}},
	}, body))
}

func TestBalancesRoutes_FriendBalanceNotFound(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	service.EXPECT().GetFriendBalance(mock.Anything, mock.Anything).Return(balanceservice.FriendBalanceOutput{}, fmt.Errorf("get person: %w", domainuser.ErrUserNotFound))

	handler := newBalancesHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/friends/"+beaID.String()+"/balance", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "person not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestBalancesRoutes_SettleUp(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)
	flat := groupID
	service.EXPECT().GetSettleUp(mock.Anything, balanceservice.SettleUpInput{
		Me:       meID,
		GroupID:  groupID,
		PersonID: beaID,
	}).Return(balanceservice.SettleUpOutput{
		Suggestions: []balanceservice.Suggestion{
			{
				From:        member(beaID, "Bea"),
				To:          member(meID, "Alex"),
				Currency:    "USD",
				AmountMinor: 5000,
				GroupID:     &flat,
			},
			{
				From:        member(meID, "Alex"),
				To:          member(beaID, "Bea"),
				Currency:    "USD",
				AmountMinor: 3000,
			},
		},
	}, nil)

	handler := newBalancesHandler(t, service, authSvc)

	var body balancesapi.SettleUpResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/settle-up?group_id="+groupID.String()+"&person_id="+beaID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)

	flatID := groupID.String()
	require.Empty(t, cmp.Diff(balancesapi.SettleUpResponseBody{
		Suggestions: []balancesapi.SuggestionBody{
			{
				From: person(beaID, "Bea"), To: person(meID, "Alex"), Currency: "USD", AmountMinor: 5000, GroupID: &flatID,
			},
			{
				From: person(meID, "Alex"), To: person(beaID, "Bea"), Currency: "USD", AmountMinor: 3000,
			},
		},
	}, body))
}

func TestBalancesRoutes_SettleUpRejectsInvalidQueryIDs(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := balancesapi.NewServiceMock(t)

	handler := newBalancesHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/settle-up?group_id=not-a-uuid", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Equal(t, "group_id must be a UUID", body.Detail)
}

func TestBalancesRoutes_RequiresCredentials(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	service := balancesapi.NewServiceMock(t)
	handler := newBalancesHandler(t, service, authSvc)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/balances", nil, nil), http.StatusUnauthorized)
	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/settle-up", nil, nil), http.StatusUnauthorized)
}
