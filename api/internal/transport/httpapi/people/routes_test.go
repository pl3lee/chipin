package people_test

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
	peopleapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/people"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID          = uuid.MustParse("0195df03-b401-7000-8000-00000000e001")
	personID      = uuid.MustParse("0195df03-b401-7000-8000-00000000e002")
	placeholderID = uuid.MustParse("0195df03-b401-7000-8000-00000000e003")
)

func newHandler(t *testing.T, service peopleapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		peopleapi.RegisterRoutes(api, service, authService)
	})
}

func newAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: meID, Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true},
	}, nil).Maybe()

	return authSvc
}

func TestPeopleRoutes_ListPeople(t *testing.T) {
	t.Parallel()

	service := peopleapi.NewServiceMock(t)
	service.EXPECT().Search(mock.Anything, peopleservice.SearchPeopleInput{UserID: meID, Query: "sam"}).Return(peopleservice.SearchPeopleOutput{
		People: []domainuser.User{
			{ID: personID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true, AvatarURL: "https://images.example.test/sam.png"},
			{ID: placeholderID, Name: "Grandma"},
		},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body peopleapi.ListPeopleResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/people?q=sam", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(peopleapi.ListPeopleResponseBody{
		People: []persontransport.Person{
			{ID: personID.String(), Name: "Sam Chen", Email: emailPtr("sam@example.com"), AvatarURL: "https://images.example.test/sam.png", IsPlaceholder: false},
			{ID: placeholderID.String(), Name: "Grandma", Email: nil, AvatarURL: "", IsPlaceholder: true},
		},
	}, body))
}

func TestPeopleRoutes_UpdatePerson(t *testing.T) {
	t.Parallel()

	service := peopleapi.NewServiceMock(t)
	service.EXPECT().UpdatePerson(mock.Anything, peopleservice.UpdatePersonInput{
		UserID: meID, PersonID: placeholderID, Name: stringPtr("Margaret"), Email: stringPtr("margaret@example.com"),
	}).Return(peopleservice.UpdatePersonOutput{
		Person: domainuser.User{ID: placeholderID, Name: "Margaret", Email: "margaret@example.com", CreatedByUserID: meID},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body persontransport.Person
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/people/"+placeholderID.String(), map[string]any{
		"name":  "Margaret",
		"email": "margaret@example.com",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(persontransport.Person{
		ID: placeholderID.String(), Name: "Margaret", Email: emailPtr("margaret@example.com"), AvatarURL: "", IsPlaceholder: true,
	}, body))
}

func TestPeopleRoutes_UpdatePersonErrors(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		serviceErr error
		status     int
		detail     string
		key        sharedapi.ErrorKey
	}{
		{name: "not found", serviceErr: domainuser.ErrUserNotFound, status: http.StatusNotFound, detail: "person not found", key: sharedapi.ErrorKeyNotFound},
		{name: "email in use", serviceErr: domainperson.ErrEmailInUse, status: http.StatusConflict, detail: "email already belongs to another person", key: sharedapi.ErrorKeyInvalidEmail},
		{name: "member not editable", serviceErr: domainperson.ErrPlaceholderOnly, status: http.StatusUnprocessableEntity, detail: "only placeholders can be edited", key: sharedapi.ErrorKeyInvalidRequest},
		{name: "invalid name", serviceErr: domainperson.ErrInvalidName, status: http.StatusUnprocessableEntity, detail: "name must be between 1 and 80 characters", key: sharedapi.ErrorKeyInvalidName},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service := peopleapi.NewServiceMock(t)
			service.EXPECT().UpdatePerson(mock.Anything, mock.Anything).Return(peopleservice.UpdatePersonOutput{}, tt.serviceErr)

			handler := newHandler(t, service, newAuth(t))

			var body sharedapi.ErrorModel
			resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/people/"+placeholderID.String(), map[string]any{"name": "Margaret"}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, tt.status, resp.StatusCode)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Status: tt.status,
				Title:  http.StatusText(tt.status),
				Detail: tt.detail,
				Key:    tt.key,
			}, body))
		})
	}
}

func TestPeopleRoutes_RequiresAuth(t *testing.T) {
	t.Parallel()

	service := peopleapi.NewServiceMock(t)
	handler := newHandler(t, service, sharedapi.NewAuthServiceMock(t))

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodGet, "/v1/people", nil, nil), http.StatusUnauthorized)
}

func emailPtr(value string) *string {
	return &value
}

func stringPtr(value string) *string {
	return &value
}
