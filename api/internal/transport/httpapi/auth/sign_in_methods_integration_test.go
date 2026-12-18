//go:build integration
// +build integration

package auth_test

import (
	"net/http"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/testutil/applefake"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	authapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/auth"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

func TestSignInMethods_Integration_ConnectAppleAddsTheIdentity(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	account := fetchAccount(t, person)

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{
		Email:         "hidden@privaterelay.appleid.com",
		EmailVerified: true,
		PrivateRelay:  true,
		Subject:       "apple-subject", Nonce: nonce})

	// The callback cannot prove who is signed in, so it only holds the identity.
	target := completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}})
	require.Equal(t, "chipin.example.test", target.Host)
	require.Equal(t, "/app/settings", target.Path)
	require.NotEmpty(t, target.Query().Get("connect_code"))
	require.False(t, methodConnected(t, person, "apple"))

	finishConnect(t, person, target)

	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
		{Connected: true, Email: stringPointer("hidden@privaterelay.appleid.com"), IsPrivateEmail: true, Provider: "apple"},
	}}, listSignInMethods(t, person)))

	require.Empty(t, cmp.Diff(account, fetchAccount(t, person)))

	require.Len(t, fake.TokenRequests(), 1)
	require.Equal(t, integrationAppleServicesID, fake.TokenRequests()[0].ClientID)
}

func TestSignInMethods_Integration_ConnectingNeverClaimsAPlaceholder(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	account := fetchAccount(t, person)

	var placeholder friendBody
	resp := person.RequestJSON(t, http.MethodPost, "/v1/friends", map[string]string{
		"email": "grandma@example.test",
		"name":  "Grandma",
	}, &placeholder)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.True(t, placeholder.IsPlaceholder)

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{
		Email:         "grandma@example.test",
		EmailVerified: true,
		Subject:       "apple-subject", Nonce: nonce})
	finishConnect(t, person, completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}}))

	require.Equal(t, []friendBody{placeholder}, fetchFriends(t, person))

	require.Empty(t, cmp.Diff(account, fetchAccount(t, person)))
}

func fetchAccount(t *testing.T, client *apitest.Client) meapi.MeResponseBody {
	t.Helper()

	var account meapi.MeResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me", nil, &account)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return account
}

type friendBody struct {
	ID            string  `json:"id"`
	Name          string  `json:"name"`
	Email         *string `json:"email"`
	IsPlaceholder bool    `json:"is_placeholder"`
}

func fetchFriends(t *testing.T, client *apitest.Client) []friendBody {
	t.Helper()

	var body struct {
		Friends []friendBody `json:"friends"`
	}
	resp := client.RequestJSON(t, http.MethodGet, "/v1/friends", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return body.Friends
}

func TestSignInMethods_Integration_ConnectRefusesAnIdentityAnotherPersonHas(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	other := server.NewAuthenticatedClient(t, "other@example.test", "Other")
	attachTestIdentity(t, server, other.UserID, "apple", "apple-shared", "")

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{
		Email:         "other@example.test",
		EmailVerified: true,
		Subject:       "apple-shared", Nonce: nonce})
	target := completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}})

	expectFinishRefused(t, person, target, http.StatusConflict, sharedapi.ErrorModel{
		Detail: "that sign-in method belongs to another person",
		Key:    sharedapi.ErrorKeyIdentityInUse,
		Status: http.StatusConflict,
		Title:  "Conflict",
	})

	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
		{Provider: "apple"},
	}}, listSignInMethods(t, person)))
}

func TestSignInMethods_Integration_ConnectRefusesASecondIdentityOfTheSameProvider(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")

	first, firstNonce := beginAppleConnect(t, person)
	fake.ExpectCode("first-code", applefake.Identity{Email: "first@example.test", EmailVerified: true, Subject: "apple-first", Nonce: firstNonce})
	finishConnect(t, person, completeAppleWebSignIn(t, server, url.Values{"code": {"first-code"}, "state": {first}}))

	second, secondNonce := beginAppleConnect(t, person)
	fake.ExpectCode("second-code", applefake.Identity{Email: "second@example.test", EmailVerified: true, Subject: "apple-second", Nonce: secondNonce})
	expectFinishRefused(t, person, completeAppleWebSignIn(t, server, url.Values{"code": {"second-code"}, "state": {second}}),
		http.StatusConflict, sharedapi.ErrorModel{
			Detail: "that sign-in method is already connected",
			Key:    sharedapi.ErrorKeyAlreadyConnected,
			Status: http.StatusConflict,
			Title:  "Conflict",
		})

	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
		{Connected: true, Email: stringPointer("first@example.test"), Provider: "apple"},
	}}, listSignInMethods(t, person)))
}

func TestSignInMethods_Integration_ConnectRefusesAReplayedIntent(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{Email: "apple@example.test", EmailVerified: true, Subject: "apple-subject", Nonce: nonce})
	finishConnect(t, person, completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}}))

	// The one-time state is gone, so the replay exchanges nothing.
	replay := completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}})
	require.Equal(t, integrationAppleFailure, replay.Scheme+"://"+replay.Host+replay.Path)
	require.Equal(t, "apple_auth_failed", replay.Query().Get("error"))
	require.Len(t, fake.TokenRequests(), 1)

	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
		{Connected: true, Email: stringPointer("apple@example.test"), Provider: "apple"},
	}}, listSignInMethods(t, person)))
}

func TestSignInMethods_Integration_ConnectRefusesAnExpiredIntent(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")

	state, nonce := beginAppleConnect(t, person)
	server.AdvanceRedis(11 * time.Minute)

	fake.ExpectCode("connect-code", applefake.Identity{Email: "apple@example.test", EmailVerified: true, Subject: "apple-subject", Nonce: nonce})
	target := completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}})

	require.Equal(t, "connect_expired", target.Query().Get("connect"))
	require.Empty(t, fake.TokenRequests(), "an expired intent must not reach the provider")
	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
		{Provider: "apple"},
	}}, listSignInMethods(t, person)))
}

func TestSignInMethods_Integration_AnotherPersonCannotFinishTheConnect(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	other := server.NewAuthenticatedClient(t, "other@example.test", "Other")

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{Email: "apple@example.test", EmailVerified: true, Subject: "apple-subject", Nonce: nonce})
	target := completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}})

	expectFinishRefused(t, other, target, http.StatusForbidden, sharedapi.ErrorModel{
		Detail: "that connect belongs to another person",
		Key:    sharedapi.ErrorKeyConnectMismatch,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	})
	require.False(t, methodConnected(t, person, "apple"))
	require.False(t, methodConnected(t, other, "apple"))

	// The refused redeem spends the code, so the person it was held for cannot
	// add the identity with a code someone else has already seen.
	expectFinishRefused(t, person, target, http.StatusGone, sharedapi.ErrorModel{
		Detail: "that connect expired or was already used",
		Key:    sharedapi.ErrorKeyConnectExpired,
		Status: http.StatusGone,
		Title:  "Gone",
	})
}

func TestSignInMethods_Integration_TheIntentDecidesThePersonNotTheBrowserSession(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	other := server.NewAuthenticatedClient(t, "other@example.test", "Other")

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{Email: "apple@example.test", EmailVerified: true, Subject: "apple-subject", Nonce: nonce})

	// The callback is a top-level browser navigation: whatever session the
	// browser still holds must not decide who gains the identity.
	form := url.Values{"code": {"connect-code"}, "state": {state}}
	response := server.RequestRaw(t, noRedirectClient(), http.MethodPost, "/v1/auth/apple/callback", strings.NewReader(form.Encode()),
		apitest.WithHeader("Content-Type", "application/x-www-form-urlencoded"),
		apitest.WithHeader("Authorization", "Bearer "+other.SessionToken))
	require.Equal(t, http.StatusSeeOther, response.StatusCode)
	target, err := url.Parse(response.Header.Get("Location"))
	require.NoError(t, err)
	require.NotEmpty(t, target.Query().Get("connect_code"))

	finishConnect(t, person, target)

	require.True(t, methodConnected(t, person, "apple"))
	require.False(t, methodConnected(t, other, "apple"))
}

func TestSignInMethods_Integration_AnAgentTokenCannotManageMethods(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")
	agentToken := person.NewAgentToken(t)

	var body sharedapi.ErrorModel
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/me/sign-in-methods", nil, &body, apitest.WithHeader("Authorization", "Bearer "+agentToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "managing sign-in methods needs a browser session",
		Key:    sharedapi.ErrorKeySessionRequired,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	}, body))

	resp = server.RequestJSON(t, nil, http.MethodDelete, "/v1/me/sign-in-methods/google", nil, &body, apitest.WithHeader("Authorization", "Bearer "+agentToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Equal(t, sharedapi.ErrorKeySessionRequired, body.Key)

	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", map[string]string{"code": "connect-code"}, &body, apitest.WithHeader("Authorization", "Bearer "+agentToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Equal(t, sharedapi.ErrorKeySessionRequired, body.Key)
}

func TestSignInMethods_Integration_TheReviewPersonCannotManageMethods(t *testing.T) {
	t.Parallel()

	server, _ := newReviewServer(t, true)
	ensureReviewPerson(t, server)

	var session struct {
		SessionToken string `json:"session_token"`
	}
	resp := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/start", authapi.EmailStartRequestBody{Email: reviewITEmail}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	var verified authapi.EmailVerifyResponseBody
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/email/verify", authapi.EmailVerifyRequestBody{Email: reviewITEmail, Code: reviewITCode}, &verified)
	session.SessionToken = verified.SessionToken
	require.Equal(t, http.StatusOK, resp.StatusCode)

	var body sharedapi.ErrorModel
	resp = server.RequestJSON(t, nil, http.MethodGet, "/v1/me/sign-in-methods", nil, &body, apitest.WithHeader("Authorization", "Bearer "+session.SessionToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "sign-in methods are not available for this person",
		Key:    sharedapi.ErrorKeyNotAvailable,
		Status: http.StatusForbidden,
		Title:  "Forbidden",
	}, body))

	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", map[string]string{"code": "connect-code"}, &body, apitest.WithHeader("Authorization", "Bearer "+session.SessionToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Equal(t, sharedapi.ErrorKeyNotAvailable, body.Key)
}

func TestSignInMethods_Integration_DisconnectRefusesTheLastMethod(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")

	var body sharedapi.ErrorModel
	resp := person.RequestJSON(t, http.MethodDelete, "/v1/me/sign-in-methods/google", nil, &body)
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Detail: "this is the person's last sign-in method",
		Key:    sharedapi.ErrorKeyLastSignInMethod,
		Status: http.StatusConflict,
		Title:  "Conflict",
	}, body))

	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
	}}, listSignInMethods(t, person)))
}

func TestSignInMethods_Integration_DisconnectAppleQueuesTheToken(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	person := server.NewAuthenticatedClient(t, "person@example.test", "Person")

	state, nonce := beginAppleConnect(t, person)
	fake.ExpectCode("connect-code", applefake.Identity{Email: "apple@example.test", EmailVerified: true, Subject: "apple-subject", Nonce: nonce})
	finishConnect(t, person, completeAppleWebSignIn(t, server, url.Values{"code": {"connect-code"}, "state": {state}}))

	resp := person.RequestJSON(t, http.MethodDelete, "/v1/me/sign-in-methods/apple", nil, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)

	var clientID, refreshToken string
	require.NoError(t, server.Pool().QueryRow(t.Context(),
		"SELECT client_id, refresh_token FROM apple_token_revocations WHERE user_id = $1::uuid",
		person.UserID,
	).Scan(&clientID, &refreshToken))
	require.Equal(t, integrationAppleServicesID, clientID)
	require.Equal(t, "refresh-apple-subject", refreshToken)

	require.Empty(t, cmp.Diff(authapi.ListSignInMethodsResponseBody{Methods: []authapi.SignInMethodBody{
		{Connected: true, Email: stringPointer("person@example.test"), Provider: "google"},
		{Provider: "apple"},
	}}, listSignInMethods(t, person)))
}

func beginAppleConnect(t *testing.T, client *apitest.Client) (string, string) {
	t.Helper()

	var body authapi.StartSignInMethodConnectResponseBody
	resp := client.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/apple/connect", map[string]any{}, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	authorize, err := url.Parse(body.StartURL)
	require.NoError(t, err)
	require.True(t, strings.HasSuffix(authorize.Path, "/auth/authorize"))
	state := authorize.Query().Get("state")
	require.NotEmpty(t, state)
	nonce := authorize.Query().Get("nonce")
	require.NotEmpty(t, nonce)

	return state, nonce
}

func finishConnect(t *testing.T, client *apitest.Client, target *url.URL) {
	t.Helper()

	resp := client.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", map[string]string{
		"code": target.Query().Get("connect_code"),
	}, nil)
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func expectFinishRefused(t *testing.T, client *apitest.Client, target *url.URL, status int, expected sharedapi.ErrorModel) {
	t.Helper()

	var body sharedapi.ErrorModel
	resp := client.RequestJSON(t, http.MethodPost, "/v1/me/sign-in-methods/connect/finish", map[string]string{
		"code": target.Query().Get("connect_code"),
	}, &body)
	require.Equal(t, status, resp.StatusCode)
	require.Empty(t, cmp.Diff(expected, body))
}

func listSignInMethods(t *testing.T, client *apitest.Client) authapi.ListSignInMethodsResponseBody {
	t.Helper()

	var body authapi.ListSignInMethodsResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/me/sign-in-methods", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return body
}

func methodConnected(t *testing.T, client *apitest.Client, provider string) bool {
	t.Helper()

	for _, method := range listSignInMethods(t, client).Methods {
		if method.Provider == provider {
			return method.Connected
		}
	}

	return false
}

func attachTestIdentity(t *testing.T, server *apitest.Server, userID string, provider string, subject string, email string) {
	t.Helper()

	resp := server.RequestJSON(t, nil, http.MethodPost, "/test/auth/identity", authapi.TestSignInIdentityRequestBody{
		Email:    email,
		Provider: provider,
		Subject:  subject,
		UserID:   userID,
	}, nil, apitest.WithHeader("X-Test-Auth-Secret", apitest.IntegrationSecret))
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}
