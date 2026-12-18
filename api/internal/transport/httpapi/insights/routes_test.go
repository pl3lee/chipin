package insights_test

import (
	"fmt"
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	insightservice "github.com/pl3lee/chipin/api/internal/service/insights"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	insightsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/insights"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID      = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID     = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	groupID   = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	expenseID = uuid.MustParse("0195df03-b401-7000-8000-000000030001")
	now       = time.Date(2026, 11, 19, 10, 0, 0, 0, time.UTC)
)

func newInsightsHandler(t *testing.T, service insightsapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		insightsapi.RegisterRoutes(api, service, authService)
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
	return domainuser.User{ID: id, Name: name, HasIdentity: true, DefaultCurrency: "USD"}
}

func people(id uuid.UUID, name string) persontransport.Person {
	return persontransport.Person{ID: id.String(), Name: name}
}

func topExpense() domainexpense.Expense {
	return domainexpense.Expense{
		ID:          expenseID,
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		GroupName:   "Flat",
		Description: "Dinner at Lupa",
		Category:    category.Dining,
		Currency:    "USD",
		TotalMinor:  8420,
		SplitMethod: split.MethodEqual,
		Date:        now,
		Repeat:      domainexpense.RepeatNone,
		Payers:      []domainexpense.Payer{{Person: member(meID, "Alex"), PaidMinor: 8420}},
		Shares: []domainexpense.Share{
			{Person: member(meID, "Alex"), OwedMinor: 4210},
			{Person: member(beaID, "Bea"), OwedMinor: 4210},
		},
		CreatedBy:     member(meID, "Alex"),
		UpdatedBy:     member(meID, "Alex"),
		CreatedAt:     now,
		UpdatedAt:     now,
		MyEffectMinor: 4210,
	}
}

func TestInsightsRoutes_GetInsights(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := insightsapi.NewServiceMock(t)
	service.EXPECT().GetInsights(mock.Anything, insightservice.InsightsInput{
		Me:              meID,
		DefaultCurrency: money.Currency("EUR"),
	}).Return(insightservice.InsightsOutput{
		Currency:     "EUR",
		Approximate:  true,
		RatesDate:    "2026-11-19",
		MyShareMinor: 4210,
		PaidMinor:    8420,
		ByCategory:   []insightservice.CategoryAmount{{Category: category.Dining, AmountMinor: 4210}},
		ByMonth:      []insightservice.MonthAmount{{Month: "2026-11", MyShareMinor: 4210, PaidMinor: 8420}},
		TopExpenses:  []domainexpense.Expense{topExpense()},
	}, nil)

	handler := newInsightsHandler(t, service, authSvc)

	var body insightsapi.InsightsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/insights", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	ratesDate := "2026-11-19"
	require.Empty(t, cmp.Diff(insightsapi.InsightsResponseBody{
		Currency:          "EUR",
		Approximate:       true,
		RatesDate:         &ratesDate,
		LeftOutCurrencies: []string{},
		MyShareMinor:      4210,
		PaidMinor:         8420,
		ByCategory:        []insightsapi.CategoryAmountBody{{Category: "dining", AmountMinor: 4210}},
		ByMonth:           []insightsapi.MonthAmountBody{{Month: "2026-11", MyShareMinor: 4210, PaidMinor: 8420}},
		TopExpenses:       []expensetransport.Expense{expensetransport.NewExpense(topExpense())},
	}, body))
}

func TestInsightsRoutes_GetInsightsPassesFilters(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := insightsapi.NewServiceMock(t)
	service.EXPECT().GetInsights(mock.Anything, insightservice.InsightsInput{
		Me:              meID,
		DefaultCurrency: money.Currency("EUR"),
		GroupID:         groupID,
		DateFrom:        time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC),
		DateTo:          time.Date(2026, 11, 19, 0, 0, 0, 0, time.UTC),
	}).Return(insightservice.InsightsOutput{
		Currency:    "EUR",
		ByCategory:  []insightservice.CategoryAmount{},
		ByMonth:     []insightservice.MonthAmount{},
		TopExpenses: []domainexpense.Expense{},
	}, nil)

	handler := newInsightsHandler(t, service, authSvc)

	var body insightsapi.InsightsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet,
		"/v1/insights?group_id="+groupID.String()+"&date_from=2026-01-01&date_to=2026-11-19", nil, &body,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(insightsapi.InsightsResponseBody{
		Currency:          "EUR",
		LeftOutCurrencies: []string{},
		ByCategory:        []insightsapi.CategoryAmountBody{},
		ByMonth:           []insightsapi.MonthAmountBody{},
		TopExpenses:       []expensetransport.Expense{},
	}, body))
}

func TestInsightsRoutes_GetInsightsRejectsInvalidDates(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		query  string
		detail string
	}{
		{name: "bad date", query: "date_from=01-01-2026", detail: "date_from must be a date in YYYY-MM-DD"},
		{name: "inverted range", query: "date_from=2026-11-19&date_to=2026-01-01", detail: "date_from must not be after date_to"},
		{name: "bad group", query: "group_id=nope", detail: "group_id must be a UUID"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			authSvc := authenticate(t)
			service := insightsapi.NewServiceMock(t)
			handler := newInsightsHandler(t, service, authSvc)

			var body sharedapi.ErrorModel
			resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/insights?"+tt.query, nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
			require.Equal(t, tt.detail, body.Detail)
		})
	}
}

func TestInsightsRoutes_GetInsightsHidesUnknownGroups(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := insightsapi.NewServiceMock(t)
	service.EXPECT().GetInsights(mock.Anything, mock.Anything).Return(insightservice.InsightsOutput{}, fmt.Errorf("group insights: %w", domaingroup.ErrGroupNotFound))

	handler := newInsightsHandler(t, service, authSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/insights?group_id="+groupID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "group not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}

func TestInsightsRoutes_GroupTotals(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := insightsapi.NewServiceMock(t)
	service.EXPECT().GetGroupTotals(mock.Anything, insightservice.GroupTotalsInput{
		ViewerID: meID,
		GroupID:  groupID,
	}).Return(insightservice.GroupTotalsOutput{
		Totals: []insightservice.GroupTotal{
			{
				Currency:   "USD",
				SpentMinor: 8420,
				Members: []insightservice.GroupTotalMember{
					{Person: member(meID, "Alex"), PaidMinor: 8420, ShareMinor: 4210},
					{Person: member(beaID, "Bea"), PaidMinor: 0, ShareMinor: 4210},
				},
			},
		},
	}, nil)

	handler := newInsightsHandler(t, service, authSvc)

	var body insightsapi.GroupTotalsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/totals", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(insightsapi.GroupTotalsResponseBody{
		Totals: []insightsapi.GroupTotalBody{
			{
				Currency:   "USD",
				SpentMinor: 8420,
				Members: []insightsapi.GroupTotalsMemberBody{
					{Person: people(meID, "Alex"), PaidMinor: 8420, ShareMinor: 4210},
					{Person: people(beaID, "Bea"), PaidMinor: 0, ShareMinor: 4210},
				},
			},
		},
	}, body))
}

func TestInsightsRoutes_GroupTotalsRequiresMembership(t *testing.T) {
	t.Parallel()

	authSvc := authenticate(t)
	service := insightsapi.NewServiceMock(t)
	service.EXPECT().GetGroupTotals(mock.Anything, mock.Anything).Return(insightservice.GroupTotalsOutput{}, fmt.Errorf("group totals: %w", domaingroup.ErrGroupNotFound))

	handler := newInsightsHandler(t, service, authSvc)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/totals", nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token")), http.StatusNotFound)
}

func TestInsightsRoutes_RequiresCredentials(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	service := insightsapi.NewServiceMock(t)
	handler := newInsightsHandler(t, service, authSvc)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/insights", nil, nil), http.StatusUnauthorized)
	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String()+"/totals", nil, nil), http.StatusUnauthorized)
}
