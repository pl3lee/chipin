package reminders_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	remindersapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/reminders"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID     = uuid.MustParse("0195df03-b401-7000-8000-000000040001")
	personID = uuid.MustParse("0195df03-b401-7000-8000-000000040002")
	groupID  = uuid.MustParse("0195df03-b401-7000-8000-000000040003")
)

func newHandler(t *testing.T, service remindersapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		remindersapi.RegisterRoutes(api, service, authService)
	})
}

func newAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: meID, Name: "Alex Rivera", HasIdentity: true},
	}, nil).Maybe()

	return authSvc
}

func TestRemindersRoutes_Send(t *testing.T) {
	t.Parallel()

	service := remindersapi.NewServiceMock(t)
	service.EXPECT().SendReminder(mock.Anything, peopleservice.SendReminderInput{
		UserID: meID, PersonID: personID, GroupID: groupID,
	}).Return(nil)

	handler := newHandler(t, service, newAuth(t))

	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/reminders", map[string]any{
		"person_id": personID.String(),
		"group_id":  groupID.String(),
	}, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestRemindersRoutes_SelfReminderRejected(t *testing.T) {
	t.Parallel()

	service := remindersapi.NewServiceMock(t)
	service.EXPECT().SendReminder(mock.Anything, mock.Anything).Return(domainperson.ErrCannotRemindSelf)

	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/reminders", map[string]any{
		"person_id": personID.String(),
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "you cannot remind yourself",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestRemindersRoutes_NoDebtRejected(t *testing.T) {
	t.Parallel()

	service := remindersapi.NewServiceMock(t)
	service.EXPECT().SendReminder(mock.Anything, mock.Anything).Return(domainperson.ErrNoDebtToRemind)
	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/reminders", map[string]any{
		"person_id": personID.String(),
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "this person does not owe you",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}
