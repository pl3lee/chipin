//go:build integration

package auth_test

import (
	"context"
	"net/http"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/auth"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

type recordingMail struct {
	mu   sync.Mutex
	code string
}

func (m *recordingMail) SendSignInCode(_ context.Context, _ string, code string) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.code = code
	return nil
}
func (m *recordingMail) Code() string { m.mu.Lock(); defer m.mu.Unlock(); return m.code }

func emailServer(t *testing.T) (*apitest.Server, *recordingMail) {
	t.Helper()
	mail := &recordingMail{}
	return apitest.NewServer(t, apitest.WithEmailGateway(mail)), mail
}
func issueEmailCode(t *testing.T, s *apitest.Server, m *recordingMail, email string) {
	t.Helper()
	resp := s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/start", authapi.EmailStartRequestBody{Email: email}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Len(t, m.Code(), 6)
}
func verifyEmail(t *testing.T, s *apitest.Server, email, code string) (*http.Response, authapi.EmailVerifyResponseBody) {
	t.Helper()
	var body authapi.EmailVerifyResponseBody
	resp := s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: email, Code: code}, &body)
	return resp, body
}

func TestEmailSignIn_ClaimsAndLinksKnownPeople(t *testing.T) {
	t.Run("new address creates local-part name", func(t *testing.T) {
		s, m := emailServer(t)
		issueEmailCode(t, s, m, "ada@example.test")
		resp, out := verifyEmail(t, s, "ada@example.test", m.Code())
		require.Equal(t, http.StatusOK, resp.StatusCode)
		var me meapi.MeResponseBody
		resp = s.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+out.SessionToken))
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, "ada", me.Name)
	})
	t.Run("placeholder is claimed", func(t *testing.T) {
		s, m := emailServer(t)
		owner := s.NewAuthenticatedClient(t, "owner@example.test", "Owner")
		var friend friendBody
		resp := owner.RequestJSON(t, http.MethodPost, "/v1/friends", map[string]string{"email": "grandma@example.test", "name": "Grandma"}, &friend)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		issueEmailCode(t, s, m, "grandma@example.test")
		resp, out := verifyEmail(t, s, "grandma@example.test", m.Code())
		require.Equal(t, http.StatusOK, resp.StatusCode)
		var me meapi.MeResponseBody
		resp = s.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+out.SessionToken))
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, friend.ID, me.ID)
	})
	t.Run("authoritative Gmail identity is linked", func(t *testing.T) {
		s, m := emailServer(t)
		member := s.NewAuthenticatedClient(t, "member@gmail.com", "Member")
		issueEmailCode(t, s, m, "member@gmail.com")
		resp, out := verifyEmail(t, s, "member@gmail.com", m.Code())
		require.Equal(t, http.StatusOK, resp.StatusCode)
		var me meapi.MeResponseBody
		resp = s.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me, apitest.WithHeader("Authorization", "Bearer "+out.SessionToken))
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, member.UserID, me.ID)
	})
}

func TestEmailSignIn_InviteOnlyChecksCodeBeforeSignup(t *testing.T) {
	mail := &recordingMail{}
	s := apitest.NewServer(t, apitest.WithEmailGateway(mail), apitest.WithSignupMode(domainuser.SignupModeInvited))
	issueEmailCode(t, s, mail, "wrong@example.test")
	var failure sharedapi.ErrorModel
	resp := s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: "wrong@example.test", Code: differentCode(mail.Code())}, &failure)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	assertEmailError(t, sharedapi.ErrorModel{Title: "Unauthorized", Status: http.StatusUnauthorized, Detail: "sign-in code is invalid", Key: sharedapi.ErrorKeyInvalidCode}, failure)
	issueEmailCode(t, s, mail, "new@example.test")
	resp = s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: "new@example.test", Code: mail.Code()}, &failure)
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	assertEmailError(t, sharedapi.ErrorModel{Title: "Forbidden", Status: http.StatusForbidden, Detail: "sign-up is closed", Key: sharedapi.ErrorKeySignupClosed}, failure)
}

func TestEmailRoutesNotFoundWhenDisabled(t *testing.T) {
	s := apitest.NewServer(t)
	resp := s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/start", authapi.EmailStartRequestBody{Email: "a@example.test"}, nil)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	resp = s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: "a@example.test", Code: "000000"}, nil)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
}

func TestEmailStartRejectsInvalidAddresses(t *testing.T) {
	for _, email := range []string{"", "foo", "Name <a@b.co>", "a@b.co, c@d.co"} {
		t.Run(email, func(t *testing.T) {
			s, mail := emailServer(t)
			var failure sharedapi.ErrorModel
			resp := s.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/start", authapi.EmailStartRequestBody{Email: email}, &failure)
			require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
			if diff := cmp.Diff(sharedapi.ErrorModel{Title: "Unprocessable Entity", Status: http.StatusUnprocessableEntity, Detail: "email is invalid", Key: sharedapi.ErrorKeyInvalidEmail}, failure); diff != "" {
				t.Errorf("response body mismatch (-want +got):\n%s", diff)
			}
			require.Empty(t, mail.Code())
		})
	}
}

func TestSettingsEmailVerifyWrongCodeIsUnprocessable(t *testing.T) {
	s, mail := emailServer(t)
	person := s.NewAuthenticatedClient(t, "person@example.test", "Person")
	resp := person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/start", map[string]string{"email": "other@example.test"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	wrongCode := differentCode(mail.Code())
	var failure sharedapi.ErrorModel
	resp = person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/verify", map[string]string{"email": "other@example.test", "code": wrongCode}, &failure)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	assertEmailError(t, sharedapi.ErrorModel{Title: "Unprocessable Entity", Status: http.StatusUnprocessableEntity, Detail: "sign-in code is invalid", Key: sharedapi.ErrorKeyInvalidCode}, failure)
}

func differentCode(code string) string {
	last := code[len(code)-1]
	if last == '9' {
		return code[:len(code)-1] + "0"
	}
	return code[:len(code)-1] + string(last+1)
}

func assertEmailError(t *testing.T, want, got sharedapi.ErrorModel) {
	t.Helper()
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("response body mismatch (-want +got):\n%s", diff)
	}
}

func TestServerInfoOffersEmailOnlyWhenConfigured(t *testing.T) {
	type info struct {
		AuthProviders []string `json:"auth_providers"`
	}
	server := apitest.NewServer(t)
	var off info
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/server", nil, &off)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotContains(t, off.AuthProviders, "email")
	mail := &recordingMail{}
	server = apitest.NewServer(t, apitest.WithEmailGateway(mail))
	var on info
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/server", nil, &on)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Contains(t, on.AuthProviders, "email")
}

func TestEmailConnectRefusesIdentityOwnedByAnotherPerson(t *testing.T) {
	server, mail := emailServer(t)
	owner := server.NewAuthenticatedClient(t, "shared@example.test", "Owner")
	attachTestIdentity(t, server, owner.UserID, "email", "shared@example.test", "shared@example.test")
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	var failure sharedapi.ErrorModel
	resp := person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/start", map[string]string{"email": "shared@example.test"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	resp = person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/verify", map[string]string{"email": "shared@example.test", "code": mail.Code()}, &failure)
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	assertEmailError(t, sharedapi.ErrorModel{Title: "Conflict", Status: http.StatusConflict, Detail: "that sign-in method belongs to another person", Key: sharedapi.ErrorKeyIdentityInUse}, failure)
}

func TestEmailConnectAddsIdentityAndLastMethodRule(t *testing.T) {
	s, mail := emailServer(t)
	person := s.NewAuthenticatedClient(t, "person@example.test", "Person")
	resp := person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/start", map[string]string{"email": "connected@example.test"}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	resp = person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/verify", map[string]string{"email": "connected@example.test", "code": mail.Code()}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	var failure sharedapi.ErrorModel
	resp = person.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/email/start", map[string]string{"email": "other@example.test"}, &failure)
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	assertEmailError(t, sharedapi.ErrorModel{Title: "Conflict", Status: http.StatusConflict, Detail: "email is already connected", Key: sharedapi.ErrorKeyAlreadyConnected}, failure)
	resp = person.RequestJSON(t, http.MethodDelete, "/v1/me/sign-in-methods/email", nil, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	resp = person.RequestJSON(t, http.MethodDelete, "/v1/me/sign-in-methods/google", nil, &failure)
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	assertEmailError(t, sharedapi.ErrorModel{Title: "Conflict", Status: http.StatusConflict, Detail: "this is the person's last sign-in method", Key: sharedapi.ErrorKeyLastSignInMethod}, failure)
}
