package me_test

import (
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	accountservice "github.com/pl3lee/chipin/api/internal/service/account"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestMeRoutes_DeleteMe(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006101")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User:    domainuser.User{ID: userID, HasIdentity: true, Name: "Sam Chen"},
		Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000006102"), UserID: userID, TokenHash: "hash"},
	}, nil)
	accountSvc := meapi.NewAccountServiceMock(t)
	accountSvc.EXPECT().DeleteAccount(mock.Anything, accountservice.DeleteAccountInput{UserID: userID}).
		Return(accountservice.DeleteAccountOutput{Deleted: domainaccount.DeleteResult{}}, nil)

	handler := newMeHandler(t, authSvc, accountSvc)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil,
		apitest.WithHeader("Authorization", "Bearer unit-token")), http.StatusNoContent)
}

func TestMeRoutes_DeleteMeRejectsAWrongConfirmation(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		body map[string]string
	}{
		{name: "lowercase word", body: map[string]string{"confirm": "delete"}},
		{name: "another word", body: map[string]string{"confirm": "yes"}},
		{name: "with padding", body: map[string]string{"confirm": " DELETE "}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			userID := uuid.MustParse("0195df03-b401-7000-8000-000000006111")
			authSvc := sharedapi.NewAuthServiceMock(t)
			authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
				User:    domainuser.User{ID: userID, HasIdentity: true},
				Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000006112"), UserID: userID, TokenHash: "hash"},
			}, nil)

			handler := newMeHandler(t, authSvc, nil)

			var body sharedapi.ErrorModel
			resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me", tt.body, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
			require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Status: http.StatusUnprocessableEntity,
				Title:  "Unprocessable Entity",
				Detail: `confirm must be "DELETE"`,
				Key:    sharedapi.ErrorKeyInvalidConfirm,
			}, body))
		})
	}
}

func TestMeRoutes_DeleteMeRequiresTheConfirmationField(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)
	handler := newMeHandler(t, authSvc, nil)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me", map[string]string{}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "validation failed",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestMeRoutes_DeleteMeRefusesAnAgentToken(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006121")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: agentAccessToken}).Return(authservice.AuthenticateOutput{
		User:  domainuser.User{ID: userID, HasIdentity: true},
		Grant: domainoauth.Grant{ID: uuid.MustParse("0195df03-b401-7000-8000-000000006122"), UserID: userID, Scopes: domainoauth.AllScopes()},
	}, nil)

	handler := newMeHandler(t, authSvc, nil)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, &body,
		apitest.WithHeader("Authorization", "Bearer "+agentAccessToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusForbidden,
		Title:  "Forbidden",
		Detail: "deleting an account needs a browser session",
		Key:    sharedapi.ErrorKeySessionRequired,
	}, body))
}

func TestMeRoutes_DeleteMeRequiresCredentials(t *testing.T) {
	t.Parallel()

	authSvc := sharedapi.NewAuthServiceMock(t)

	handler := newMeHandler(t, authSvc, nil)

	apitest.AssertStatus(t, apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, nil), http.StatusUnauthorized)
}

func TestMeRoutes_DeleteMeOnADeletedPersonIsUnauthorized(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-000000006131")
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User:    domainuser.User{ID: userID, HasIdentity: true},
		Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-000000006132"), UserID: userID, TokenHash: "hash"},
	}, nil)
	accountSvc := meapi.NewAccountServiceMock(t)
	accountSvc.EXPECT().DeleteAccount(mock.Anything, accountservice.DeleteAccountInput{UserID: userID}).
		Return(accountservice.DeleteAccountOutput{}, domainaccount.ErrPersonNotFound)

	handler := newMeHandler(t, authSvc, accountSvc)

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/me", map[string]string{"confirm": "DELETE"}, &body,
		apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "invalid session",
		Key:    sharedapi.ErrorKeyInvalidSession,
	}, body))
}
