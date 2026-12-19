package auth

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"testing"
	"time"

	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/require"
)

type googleProviderStub struct {
	authorizationStates []string
	configured          bool
	exchangeCodes       []string
	exchangeErr         error
	identity            googleIdentity
}

func (s *googleProviderStub) Configured() bool { return s.configured }

func (s *googleProviderStub) AuthorizationURL(state string) string {
	s.authorizationStates = append(s.authorizationStates, state)
	return "https://accounts.example.test/authorize?state=" + url.QueryEscape(state)
}

func (s *googleProviderStub) ExchangeIdentity(_ context.Context, code string) (googleIdentity, error) {
	s.exchangeCodes = append(s.exchangeCodes, code)
	return s.identity, s.exchangeErr
}

type googleLoginStub struct {
	err    error
	inputs []authservice.LoginWithGoogleInput
	output authservice.LoginWithGoogleOutput
}

func (s *googleLoginStub) LoginWithGoogle(_ context.Context, input authservice.LoginWithGoogleInput) (authservice.LoginWithGoogleOutput, error) {
	s.inputs = append(s.inputs, input)
	return s.output, s.err
}

func TestGoogleSignInCompletesTheOneTimeProtocol(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	store := newOAuthStateStore(time.Minute)
	store.now = func() time.Time { return now }
	provider := &googleProviderStub{
		configured: true,
		identity: googleIdentity{
			Subject: "google-subject", Email: "person@example.com",
			Name: "Person", AvatarURL: "https://images.example.test/person.png",
		},
	}
	login := &googleLoginStub{output: authservice.LoginWithGoogleOutput{SessionToken: "session token/+"}}
	signIn := &googleSignIn{
		failureRedirect: "https://app.example.test/auth/callback?existing=keep",
		generateState:   func() (string, error) { return "oauth-state", nil },
		login:           login,
		provider:        provider,
		stateStore:      store,
		successRedirect: "https://app.example.test/auth/callback?existing=keep",
	}

	require.Equal(t,
		"https://accounts.example.test/authorize?state=oauth-state",
		signIn.Begin(googleSignInStart{WebState: "return / dashboard"}),
	)
	require.Equal(t, []string{"oauth-state"}, provider.authorizationStates)

	target := signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "authorization-code"})
	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "keep", parsedTarget.Query().Get("existing"))
	require.Equal(t, "return / dashboard", parsedTarget.Query().Get("state"))
	require.Equal(t, "session token/+", parsedTarget.Query().Get("sessionToken"))
	require.Equal(t, []string{"authorization-code"}, provider.exchangeCodes)
	require.Equal(t, []authservice.LoginWithGoogleInput{{
		GoogleSubject: "google-subject",
		Email:         "person@example.com",
		Name:          "Person",
		AvatarURL:     "https://images.example.test/person.png",
	}}, login.inputs)

	requireFailureRedirect(t, signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "replay"}))
	require.Equal(t, []string{"authorization-code"}, provider.exchangeCodes)
}

func TestGoogleSignInSignsInAnIdentityWithoutAVerifiedEmail(t *testing.T) {
	t.Parallel()

	provider := &googleProviderStub{configured: true, identity: googleIdentity{Subject: "google-subject", Name: "Person"}}
	login := &googleLoginStub{output: authservice.LoginWithGoogleOutput{SessionToken: "session-token"}}
	signIn := testGoogleSignIn(provider, login, newOAuthStateStore(time.Minute))
	require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state"}))

	target := signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "authorization-code"})
	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "session-token", parsedTarget.Query().Get("sessionToken"))
	require.Equal(t, []authservice.LoginWithGoogleInput{{GoogleSubject: "google-subject", Name: "Person"}}, login.inputs)
}

func TestGoogleSignInRejectsExpiredStateBeforeProviderContact(t *testing.T) {
	t.Parallel()

	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	store := newOAuthStateStore(time.Minute)
	store.now = func() time.Time { return now }
	provider := &googleProviderStub{configured: true}
	signIn := testGoogleSignIn(provider, &googleLoginStub{}, store)
	require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state"}))

	now = now.Add(time.Minute)
	requireFailureRedirect(t, signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "code"}))
	require.Empty(t, provider.exchangeCodes)
}

func TestGoogleSignInConsumesStateBeforeProviderDenial(t *testing.T) {
	t.Parallel()

	provider := &googleProviderStub{configured: true}
	signIn := testGoogleSignIn(provider, &googleLoginStub{}, newOAuthStateStore(time.Minute))
	require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state"}))

	requireFailureRedirect(t, signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", OAuthError: "access_denied"}))
	requireFailureRedirect(t, signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "replay"}))
	require.Empty(t, provider.exchangeCodes)
}

func TestGoogleSignInFailsClosedAtEveryProtocolBoundary(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		callback   googleSignInCallback
		configure  func(*googleProviderStub, *googleLoginStub)
		wantCalls  int
		wantLogins int
	}{
		{name: "missing code", callback: googleSignInCallback{State: "oauth-state"}},
		{name: "exchange failure", callback: googleSignInCallback{State: "oauth-state", Code: "code"}, wantCalls: 1, configure: func(provider *googleProviderStub, _ *googleLoginStub) {
			provider.exchangeErr = errors.New("exchange failed")
		}},
		{name: "missing subject", callback: googleSignInCallback{State: "oauth-state", Code: "code"}, wantCalls: 1, configure: func(provider *googleProviderStub, _ *googleLoginStub) {
			provider.identity.Email = "person@example.com"
		}},
		{name: "application login failure", callback: googleSignInCallback{State: "oauth-state", Code: "code"}, wantCalls: 1, wantLogins: 1, configure: func(provider *googleProviderStub, login *googleLoginStub) {
			provider.identity = googleIdentity{Subject: "google-subject", Email: "person@example.com"}
			login.err = errors.New("login failed")
		}},
		{name: "empty session token", callback: googleSignInCallback{State: "oauth-state", Code: "code"}, wantCalls: 1, wantLogins: 1, configure: func(provider *googleProviderStub, _ *googleLoginStub) {
			provider.identity = googleIdentity{Subject: "google-subject", Email: "person@example.com"}
		}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			provider := &googleProviderStub{configured: true}
			login := &googleLoginStub{}
			if tt.configure != nil {
				tt.configure(provider, login)
			}
			signIn := testGoogleSignIn(provider, login, newOAuthStateStore(time.Minute))
			require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state"}))

			requireFailureRedirect(t, signIn.Complete(t.Context(), tt.callback))
			require.Len(t, provider.exchangeCodes, tt.wantCalls)
			require.Len(t, login.inputs, tt.wantLogins)
		})
	}
}

func TestGoogleSignInBeginRequiresConfigurationAndState(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name          string
		configured    bool
		generateState func() (string, error)
	}{
		{name: "missing configuration", generateState: func() (string, error) { return "oauth-state", nil }},
		{name: "state error", configured: true, generateState: func() (string, error) { return "", errors.New("entropy unavailable") }},
		{name: "empty state", configured: true, generateState: func() (string, error) { return "", nil }},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			provider := &googleProviderStub{configured: tt.configured}
			signIn := testGoogleSignIn(provider, &googleLoginStub{}, newOAuthStateStore(time.Minute))
			signIn.generateState = tt.generateState

			requireFailureRedirect(t, signIn.Begin(googleSignInStart{WebState: "web-state"}))
			require.Empty(t, provider.authorizationStates)
		})
	}
}

func testGoogleSignIn(provider googleIdentityProvider, login googleLogin, store googleStateStore) *googleSignIn {
	return &googleSignIn{
		failureRedirect: "https://app.example.test/auth/callback",
		generateState:   func() (string, error) { return "oauth-state", nil },
		login:           login,
		provider:        provider,
		settingsBase:    "https://app.example.test/app/settings",
		stateStore:      store,
		successRedirect: "https://app.example.test/auth/callback",
	}
}

func TestGoogleSignInCarriesTheInviteTokenThroughTheState(t *testing.T) {
	t.Parallel()

	provider := &googleProviderStub{
		configured: true,
		identity:   googleIdentity{Subject: "google-subject", Email: "person@example.com"},
	}
	login := &googleLoginStub{output: authservice.LoginWithGoogleOutput{SessionToken: "session-token"}}
	signIn := testGoogleSignIn(provider, login, newOAuthStateStore(time.Minute))

	require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state", Invite: "invite-token"}))
	target := signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "code"})

	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "session-token", parsedTarget.Query().Get("sessionToken"))
	require.Equal(t, "invite-token", login.inputs[0].InviteToken)

	signIn.stateStore = newOAuthStateStore(time.Minute)
	require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state", Invite: "not a token!"}))
	signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "code"})

	require.Empty(t, login.inputs[1].InviteToken)
}

func TestGoogleSignInSendsASignupClosedPersonBackToSignIn(t *testing.T) {
	t.Parallel()

	provider := &googleProviderStub{
		configured: true,
		identity:   googleIdentity{Subject: "google-subject", Email: "person@example.com"},
	}
	login := &googleLoginStub{err: fmt.Errorf("authorize signup: %w", domainuser.ErrSignupClosed)}
	signIn := testGoogleSignIn(provider, login, newOAuthStateStore(time.Minute))

	require.NotEmpty(t, signIn.Begin(googleSignInStart{WebState: "web-state"}))
	target := signIn.Complete(t.Context(), googleSignInCallback{State: "oauth-state", Code: "code"})

	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "signup_closed", parsedTarget.Query().Get("error"))
	require.Empty(t, parsedTarget.Query().Get("sessionToken"))
}

func requireFailureRedirect(t *testing.T, target string) {
	t.Helper()
	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "google_auth_failed", parsedTarget.Query().Get("error"))
}
