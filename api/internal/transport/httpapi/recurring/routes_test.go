package recurring_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	recurringapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/recurring"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	alex = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c001"), Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}
	sam  = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c002"), Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
)

func uid(value byte) uuid.UUID {
	var id uuid.UUID
	id[0] = 0x01
	id[6] = 0x70
	id[15] = value

	return id
}

func sampleTemplate() domainexpense.Expense {
	created := time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)

	return domainexpense.Expense{
		ID:          uid(1),
		Kind:        domainexpense.KindExpense,
		Description: "Rent",
		Category:    domaincategory.Rent,
		Currency:    "USD",
		TotalMinor:  100000,
		SplitMethod: domainsplit.MethodEqual,
		Date:        time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 100000}},
		Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 50000}, {Person: sam, OwedMinor: 50000}},
		Repeat:      domainexpense.RepeatMonthly,
		CreatedBy:   alex,
		UpdatedBy:   alex,
		CreatedAt:   created,
		UpdatedAt:   created,
	}
}

func newHandler(t *testing.T, service recurringapi.RecurringService, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		recurringapi.RegisterRoutes(api, authService, service)
	})
}

func TestListSchedules(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := recurringapi.NewRecurringServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: alex}, nil)
	template := sampleTemplate()
	service.EXPECT().ListSchedules(mock.Anything, alex.ID).Return([]domainexpense.Schedule{{
		ID:        uid(2),
		Template:  template,
		Frequency: domainexpense.RepeatMonthly,
		NextDate:  time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC),
	}}, nil)

	handler := newHandler(t, service, authService)

	var body recurringapi.ListSchedulesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/recurring", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(recurringapi.ListSchedulesResponseBody{Schedules: []recurringapi.ScheduleBody{{
		ID:        uid(2).String(),
		Frequency: "monthly",
		NextDate:  "2026-12-01",
		Template:  expensetransport.NewExpense(template),
	}}}, body))
}

func TestStopSchedule(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := recurringapi.NewRecurringServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().StopSchedule(mock.Anything, recurringservice.StopScheduleInput{ActorID: alex.ID, ScheduleID: uid(2)}).
		Return(domainexpense.Schedule{ID: uid(2)}, nil)

	handler := newHandler(t, service, authService)

	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/recurring/"+uid(2).String(), nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestStopScheduleNotFound(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	service := recurringapi.NewRecurringServiceMock(t)
	authService.EXPECT().Authenticate(mock.Anything, mock.Anything).Return(authservice.AuthenticateOutput{User: alex}, nil)
	service.EXPECT().StopSchedule(mock.Anything, mock.Anything).Return(domainexpense.Schedule{}, domainexpense.ErrScheduleNotFound)

	handler := newHandler(t, service, authService)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/recurring/"+uid(2).String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusNotFound,
		Title:  "Not Found",
		Detail: "recurring schedule not found",
		Key:    sharedapi.ErrorKeyNotFound,
	}, body))
}
