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
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	"github.com/pl3lee/chipin/api/internal/testutil/applefake"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

const (
	integrationAppleBundleID    = "app.chipin.mobile"
	integrationAppleFailure     = "https://chipin.example.test/auth/callback"
	integrationAppleKeyID       = "KEY1234567"
	integrationAppleRedirectURL = "https://chipin.example.test/api/auth/apple/callback"
	integrationAppleServicesID  = "app.chipin.web"
	integrationAppleSuccess     = "https://chipin.example.test/auth/callback"
	integrationAppleTeamID      = "TEAM123456"
)

func TestAppleSignIn_Integration_WebFlowSignsInANewPerson(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)

	state, nonce := beginAppleWebSignIn(t, server)
	fake.ExpectCode("authorization-code", applefake.Identity{
		Email:         "grace@example.test",
		EmailVerified: true,
		Nonce:         nonce,
		Subject:       "apple-subject",
	})

	target := completeAppleWebSignIn(t, server, url.Values{
		"code":  {"authorization-code"},
		"state": {state},
		"user":  {`{"name":{"firstName":"Grace","lastName":"Hopper"}}`},
	})
	sessionToken := requireAppleSessionToken(t, target)
	person := fetchApplePerson(t, server, sessionToken)
	require.Empty(t, cmp.Diff(me.MeResponseBody{
		ID:              person.ID,
		Name:            "Grace Hopper",
		Email:           stringPointer("grace@example.test"),
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
		// A person who signs up after the first-run flow shipped has
		// never seen it.
		NeedsOnboarding: true,
	}, person))

	require.Len(t, fake.TokenRequests(), 1)
	require.Equal(t, integrationAppleServicesID, fake.TokenRequests()[0].ClientID)
	require.Equal(t, integrationAppleRedirectURL, fake.TokenRequests()[0].RedirectURI)
}

func TestAppleSignIn_Integration_RefusesATokenThatProvesNothing(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		identity func(nonce string) applefake.Identity
	}{
		{name: "another app asked for the token", identity: func(nonce string) applefake.Identity {
			return applefake.Identity{Audience: "app.other", Email: "person@example.test", EmailVerified: true, Nonce: nonce, Subject: "apple-subject"}
		}},
		{name: "not issued by Apple", identity: func(nonce string) applefake.Identity {
			return applefake.Identity{Email: "person@example.test", EmailVerified: true, Issuer: "https://appleid.example.test", Nonce: nonce, Subject: "apple-subject"}
		}},
		{name: "expired", identity: func(nonce string) applefake.Identity {
			return applefake.Identity{Email: "person@example.test", EmailVerified: true, ExpiresAt: time.Now().Add(-time.Minute), Nonce: nonce, Subject: "apple-subject"}
		}},
		{name: "signed with another key", identity: func(nonce string) applefake.Identity {
			return applefake.Identity{Email: "person@example.test", EmailVerified: true, Nonce: nonce, SignWithForeignKey: true, Subject: "apple-subject"}
		}},
		{name: "nonce of another sign-in", identity: func(string) applefake.Identity {
			return applefake.Identity{Email: "person@example.test", EmailVerified: true, Nonce: "another-nonce", Subject: "apple-subject"}
		}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
			server := newAppleTestServer(t, fake, privateKeyPEM)

			state, nonce := beginAppleWebSignIn(t, server)
			fake.ExpectCode("authorization-code", tt.identity(nonce))

			target := completeAppleWebSignIn(t, server, url.Values{"code": {"authorization-code"}, "state": {state}})
			require.Equal(t, integrationAppleFailure, target.Scheme+"://"+target.Host+target.Path)
			require.Equal(t, "apple_auth_failed", target.Query().Get("error"))
			require.Empty(t, target.Query().Get("sessionToken"))
		})
	}
}

func TestAppleSignIn_Integration_LinksAPersonByVerifiedEmail(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	placeholder := server.NewAuthenticatedClient(t, "grandma@example.test", "Grandma")

	state, nonce := beginAppleWebSignIn(t, server)
	fake.ExpectCode("authorization-code", applefake.Identity{
		Email:         "grandma@example.test",
		EmailVerified: true,
		Nonce:         nonce,
		Subject:       "apple-subject",
	})

	target := completeAppleWebSignIn(t, server, url.Values{"code": {"authorization-code"}, "state": {state}})
	sessionToken := requireAppleSessionToken(t, target)

	person := fetchApplePerson(t, server, sessionToken)
	require.Equal(t, placeholder.UserID, person.ID)
	require.Empty(t, cmp.Diff(me.MeResponseBody{
		ID:              placeholder.UserID,
		Name:            "Grandma",
		Email:           stringPointer("grandma@example.test"),
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
		// This person signed in before, so the Apple sign-in links to the row
		// they already have and leaves the first-run flow behind.
		NeedsOnboarding: false,
	}, person))
}

func TestAppleSignIn_Integration_CreatesANewPersonForARelayAddress(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	existing := server.NewAuthenticatedClient(t, "abc123@privaterelay.appleid.com", "Someone Else")

	state, nonce := beginAppleWebSignIn(t, server)
	fake.ExpectCode("authorization-code", applefake.Identity{
		Email:         "abc123@privaterelay.appleid.com",
		EmailVerified: true,
		Nonce:         nonce,
		PrivateRelay:  true,
		Subject:       "apple-subject",
	})

	target := completeAppleWebSignIn(t, server, url.Values{"code": {"authorization-code"}, "state": {state}})
	person := fetchApplePerson(t, server, requireAppleSessionToken(t, target))
	require.NotEqual(t, existing.UserID, person.ID)
	require.NotEmpty(t, person.ID)
	require.Empty(t, cmp.Diff(me.MeResponseBody{
		ID:    person.ID,
		Name:  "abc123",
		Email: nil,
		// The address already belongs to someone on this server, so the new
		// person is created without one rather than taking it from them.
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
		// A person who signs up after the first-run flow shipped has
		// never seen it.
		NeedsOnboarding: true,
	}, person))
}

func TestAppleSignIn_Integration_RefusesAStrangerOnAnInviteOnlyServer(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM, apitest.WithSignupMode(domainuser.SignupModeInvited))

	state, nonce := beginAppleWebSignIn(t, server)
	fake.ExpectCode("authorization-code", applefake.Identity{
		Email:         "stranger@example.test",
		EmailVerified: true,
		Nonce:         nonce,
		Subject:       "apple-subject",
	})

	target := completeAppleWebSignIn(t, server, url.Values{"code": {"authorization-code"}, "state": {state}})
	require.Equal(t, "signup_closed", target.Query().Get("error"))
	require.Empty(t, target.Query().Get("sessionToken"))
}

func TestAppleSignIn_Integration_AppFlowExchangesTheCodeAndSignsIn(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)
	fake.ExpectCode("authorization-code", applefake.Identity{
		Nonce:   applegateway.HashNonce("raw-nonce"),
		Subject: "apple-subject",
	})

	var body appleMobileSignInResponse
	response := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/apple/mobile", map[string]string{
		"authorization_code": "authorization-code",
		"identity_token": fake.IdentityToken(applefake.Identity{
			Email:         "app@example.test",
			EmailVerified: true,
			Nonce:         applegateway.HashNonce("raw-nonce"),
			Subject:       "apple-subject",
		}),
		"name":  "Grace Hopper",
		"nonce": "raw-nonce",
	}, &body)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.NotEmpty(t, body.SessionToken)

	person := fetchApplePerson(t, server, body.SessionToken)
	require.NotEmpty(t, person.ID)
	require.Empty(t, cmp.Diff(me.MeResponseBody{
		ID:              person.ID,
		Name:            "Grace Hopper",
		Email:           stringPointer("app@example.test"),
		AvatarURL:       "",
		IsPlaceholder:   false,
		DefaultCurrency: domainuser.DefaultCurrency,
		// A person who signs up after the first-run flow shipped has
		// never seen it.
		NeedsOnboarding: true,
	}, person))

	require.Len(t, fake.TokenRequests(), 1)
	require.Equal(t, integrationAppleBundleID, fake.TokenRequests()[0].ClientID)
	require.Empty(t, fake.TokenRequests()[0].RedirectURI)
}

func TestAppleSignIn_Integration_AppFlowRefusesADifferentNonce(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
	server := newAppleTestServer(t, fake, privateKeyPEM)

	response := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/apple/mobile", map[string]string{
		"authorization_code": "authorization-code",
		"identity_token": fake.IdentityToken(applefake.Identity{
			Nonce:   applegateway.HashNonce("another-nonce"),
			Subject: "apple-subject",
		}),
		"nonce": "raw-nonce",
	}, nil)
	apitest.AssertStatus(t, response, http.StatusUnauthorized)
	require.Empty(t, fake.TokenRequests())
}

func TestAppleSignIn_Integration_AppFlowRefusesACodeAppleRejects(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name          string
		code          string
		tokenRequests int
	}{
		{name: "used or expired code", code: "used-code", tokenRequests: 1},
		{name: "empty code", code: "", tokenRequests: 0},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: integrationAppleBundleID, ServicesID: integrationAppleServicesID})
			server := newAppleTestServer(t, fake, privateKeyPEM)

			var body sharedapi.ErrorModel
			response := server.RequestJSON(t, nil, http.MethodPost, "/v1/auth/apple/mobile", map[string]string{
				"authorization_code": tt.code,
				"identity_token": fake.IdentityToken(applefake.Identity{
					Nonce:   applegateway.HashNonce("raw-nonce"),
					Subject: "apple-subject",
				}),
				"nonce": "raw-nonce",
			}, &body)

			require.Equal(t, http.StatusUnauthorized, response.StatusCode)
			require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
				Detail: "invalid apple sign-in",
				Key:    sharedapi.ErrorKeyInvalidCredentials,
				Status: http.StatusUnauthorized,
				Title:  "Unauthorized",
			}, body))
			require.Len(t, fake.TokenRequests(), tt.tokenRequests)
		})
	}
}

type appleMobileSignInResponse struct {
	SessionToken string `json:"session_token"`
}

func newAppleTestServer(t *testing.T, fake *applefake.Server, privateKeyPEM string, opts ...apitest.ServerOption) *apitest.Server {
	t.Helper()

	apple := apitest.WithApple(apitest.AppleOptions{
		BaseURL:         fake.URL,
		BundleID:        integrationAppleBundleID,
		FailureRedirect: integrationAppleFailure,
		KeyID:           integrationAppleKeyID,
		PrivateKey:      privateKeyPEM,
		RedirectURL:     integrationAppleRedirectURL,
		ServicesID:      integrationAppleServicesID,
		SuccessRedirect: integrationAppleSuccess,
		TeamID:          integrationAppleTeamID,
	})

	return apitest.NewServer(t, append([]apitest.ServerOption{apple}, opts...)...)
}

func beginAppleWebSignIn(t *testing.T, server *apitest.Server) (string, string) {
	t.Helper()

	response := server.RequestRaw(t, noRedirectClient(), http.MethodGet, "/v1/auth/apple/start?web_state=web-state&invite=", nil)
	require.Equal(t, http.StatusFound, response.StatusCode)

	authorize, err := url.Parse(response.Header.Get("Location"))
	require.NoError(t, err)
	require.True(t, strings.HasSuffix(authorize.Path, "/auth/authorize"))
	require.Equal(t, integrationAppleServicesID, authorize.Query().Get("client_id"))
	require.Equal(t, integrationAppleRedirectURL, authorize.Query().Get("redirect_uri"))
	require.Equal(t, "form_post", authorize.Query().Get("response_mode"))
	require.Equal(t, "name email", authorize.Query().Get("scope"))

	state := authorize.Query().Get("state")
	nonce := authorize.Query().Get("nonce")
	require.NotEmpty(t, state)
	require.NotEmpty(t, nonce)

	return state, nonce
}

func completeAppleWebSignIn(t *testing.T, server *apitest.Server, form url.Values) *url.URL {
	t.Helper()

	response := server.RequestRaw(t, noRedirectClient(), http.MethodPost, "/v1/auth/apple/callback", strings.NewReader(form.Encode()),
		apitest.WithHeader("Content-Type", "application/x-www-form-urlencoded"))
	require.Equal(t, http.StatusSeeOther, response.StatusCode)

	target, err := url.Parse(response.Header.Get("Location"))
	require.NoError(t, err)

	return target
}

func requireAppleSessionToken(t *testing.T, target *url.URL) string {
	t.Helper()

	require.Equal(t, integrationAppleSuccess, target.Scheme+"://"+target.Host+target.Path)
	require.Equal(t, "web-state", target.Query().Get("state"))
	sessionToken := target.Query().Get("sessionToken")
	require.NotEmpty(t, sessionToken)

	return sessionToken
}

func fetchApplePerson(t *testing.T, server *apitest.Server, sessionToken string) me.MeResponseBody {
	t.Helper()

	var person me.MeResponseBody
	response := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &person, apitest.WithHeader("Authorization", "Bearer "+sessionToken))
	require.Equal(t, http.StatusOK, response.StatusCode)

	return person
}

func noRedirectClient() *http.Client {
	return &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error {
		return http.ErrUseLastResponse
	}}
}

func stringPointer(value string) *string {
	return &value
}
