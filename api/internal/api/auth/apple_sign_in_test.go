package auth

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/require"
)

type appleProviderStub struct {
	configured     bool
	authorization  []applegateway.AuthorizationInput
	nativeErr      error
	nativeIdentity applegateway.Identity
	nativeInputs   []applegateway.NativeSignInInput
	webErr         error
	webIdentity    applegateway.Identity
	webInputs      []applegateway.WebSignInInput
}

func (s *appleProviderStub) Configured() bool { return s.configured }

func (s *appleProviderStub) AuthorizationURL(input applegateway.AuthorizationInput) string {
	s.authorization = append(s.authorization, input)
	return "https://appleid.example.test/auth/authorize?state=" + url.QueryEscape(input.State)
}

func (s *appleProviderStub) CompleteWebSignIn(_ context.Context, input applegateway.WebSignInInput) (applegateway.Identity, error) {
	s.webInputs = append(s.webInputs, input)
	return s.webIdentity, s.webErr
}

func (s *appleProviderStub) CompleteNativeSignIn(_ context.Context, input applegateway.NativeSignInInput) (applegateway.Identity, error) {
	s.nativeInputs = append(s.nativeInputs, input)
	return s.nativeIdentity, s.nativeErr
}

type appleLoginStub struct {
	err    error
	inputs []authservice.LoginWithAppleInput
	output authservice.LoginWithAppleOutput
}

func (s *appleLoginStub) LoginWithApple(_ context.Context, input authservice.LoginWithAppleInput) (authservice.LoginWithAppleOutput, error) {
	s.inputs = append(s.inputs, input)
	return s.output, s.err
}

func TestAppleSignInCompletesTheWebProtocol(t *testing.T) {
	t.Parallel()

	provider := &appleProviderStub{
		configured: true,
		webIdentity: applegateway.Identity{
			Subject:       "apple-subject",
			Email:         "person@example.test",
			EmailVerified: true,
			ClientID:      "app.chipin.web",
			RefreshToken:  "refresh-token",
		},
	}
	login := &appleLoginStub{output: authservice.LoginWithAppleOutput{SessionToken: "session token/+"}}
	signIn := testAppleSignIn(provider, login)

	require.Equal(t,
		"https://appleid.example.test/auth/authorize?state=apple-state",
		signIn.Begin(appleSignInStart{WebState: "return / dashboard", Invite: "invite-token"}),
	)
	require.Equal(t, []applegateway.AuthorizationInput{{Nonce: "apple-nonce", State: "apple-state"}}, provider.authorization)

	target := signIn.Complete(t.Context(), appleSignInCallback{
		Code:  "authorization-code",
		State: "apple-state",
		User:  `{"name":{"firstName":"Ada","lastName":"Lovelace"},"email":"person@example.test"}`,
	})
	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "app.example.test", parsedTarget.Host)
	require.Equal(t, "/auth/callback", parsedTarget.Path)
	require.Equal(t, "return / dashboard", parsedTarget.Query().Get("state"))
	require.Equal(t, "session token/+", parsedTarget.Query().Get("sessionToken"))

	require.Equal(t, []applegateway.WebSignInInput{{Code: "authorization-code", Nonce: "apple-nonce"}}, provider.webInputs)
	require.Equal(t, []authservice.LoginWithAppleInput{{
		AppleSubject:  "apple-subject",
		Email:         "person@example.test",
		EmailVerified: true,
		Name:          "Ada Lovelace",
		ClientID:      "app.chipin.web",
		RefreshToken:  "refresh-token",
		InviteToken:   "invite-token",
	}}, login.inputs)

	requireAppleFailureRedirect(t, signIn.Complete(t.Context(), appleSignInCallback{Code: "replay", State: "apple-state"}))
	require.Len(t, provider.webInputs, 1)
}

func TestAppleSignInRejectsCallbacksItCannotBindToItsOwnRequest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		callback  appleSignInCallback
		configure func(*appleProviderStub, *appleLoginStub)
	}{
		{name: "unknown state", callback: appleSignInCallback{Code: "code", State: "other-state"}},
		{name: "provider denial", callback: appleSignInCallback{State: "apple-state", Error: "user_cancelled_authorize"}},
		{name: "missing code", callback: appleSignInCallback{State: "apple-state"}},
		{name: "code exchange or identity token failure", callback: appleSignInCallback{Code: "code", State: "apple-state"}, configure: func(provider *appleProviderStub, _ *appleLoginStub) {
			provider.webErr = errors.New("invalid signature")
		}},
		{name: "application login failure", callback: appleSignInCallback{Code: "code", State: "apple-state"}, configure: func(_ *appleProviderStub, login *appleLoginStub) {
			login.err = errors.New("login failed")
		}},
		{name: "empty session token", callback: appleSignInCallback{Code: "code", State: "apple-state"}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			provider := &appleProviderStub{configured: true, webIdentity: applegateway.Identity{Subject: "apple-subject"}}
			login := &appleLoginStub{}
			if tt.configure != nil {
				tt.configure(provider, login)
			}
			signIn := testAppleSignIn(provider, login)
			require.NotEmpty(t, signIn.Begin(appleSignInStart{WebState: "web-state"}))

			requireAppleFailureRedirect(t, signIn.Complete(t.Context(), tt.callback))
		})
	}
}

func TestAppleSignInSendsAnInviteOnlyRefusalBackToSignIn(t *testing.T) {
	t.Parallel()

	provider := &appleProviderStub{configured: true, webIdentity: applegateway.Identity{Subject: "apple-subject"}}
	login := &appleLoginStub{err: fmt.Errorf("authorize signup: %w", domainuser.ErrSignupClosed)}
	signIn := testAppleSignIn(provider, login)
	require.NotEmpty(t, signIn.Begin(appleSignInStart{WebState: "web-state"}))

	target := signIn.Complete(t.Context(), appleSignInCallback{Code: "code", State: "apple-state"})
	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "signup_closed", parsedTarget.Query().Get("error"))
	require.Empty(t, parsedTarget.Query().Get("sessionToken"))
}

func TestAppleSignInBeginsOnlyWithANonceAndConfiguration(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name          string
		configured    bool
		generateNonce func() (string, error)
		generateState func() (string, error)
	}{
		{name: "missing configuration", generateNonce: okAppleNonce(), generateState: okAppleState()},
		{name: "state error", configured: true, generateNonce: okAppleNonce(), generateState: func() (string, error) { return "", errors.New("entropy unavailable") }},
		{name: "nonce error", configured: true, generateNonce: func() (string, error) { return "", errors.New("entropy unavailable") }, generateState: okAppleState()},
		{name: "empty nonce", configured: true, generateNonce: func() (string, error) { return "", nil }, generateState: okAppleState()},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			provider := &appleProviderStub{configured: tt.configured}
			signIn := testAppleSignIn(provider, &appleLoginStub{})
			signIn.generateNonce = tt.generateNonce
			signIn.generateState = tt.generateState

			requireAppleFailureRedirect(t, signIn.Begin(appleSignInStart{WebState: "web-state"}))
			require.Empty(t, provider.authorization)
		})
	}
}

func TestAppleSignInCompletesTheAppProtocol(t *testing.T) {
	t.Parallel()

	provider := &appleProviderStub{
		configured: true,
		nativeIdentity: applegateway.Identity{
			Subject:       "apple-subject",
			Email:         "person@example.test",
			EmailVerified: true,
			ClientID:      "app.chipin.mobile",
			RefreshToken:  "refresh-token",
		},
	}
	login := &appleLoginStub{output: authservice.LoginWithAppleOutput{SessionToken: "session-token"}}
	signIn := testAppleSignIn(provider, login)

	result, err := signIn.CompleteMobile(t.Context(), appleMobileSignInRequest{
		IdentityToken:     "identity-token",
		AuthorizationCode: "authorization-code",
		Nonce:             "raw-nonce",
		Name:              " Ada Lovelace ",
		Invite:            "invite-token",
	})
	require.NoError(t, err)
	require.Equal(t, appleSignInResult{SessionToken: "session-token"}, result)
	require.Equal(t, []applegateway.NativeSignInInput{{
		Code:          "authorization-code",
		IdentityToken: "identity-token",
		RawNonce:      "raw-nonce",
	}}, provider.nativeInputs)
	require.Equal(t, []authservice.LoginWithAppleInput{{
		AppleSubject:  "apple-subject",
		Email:         "person@example.test",
		EmailVerified: true,
		Name:          "Ada Lovelace",
		ClientID:      "app.chipin.mobile",
		RefreshToken:  "refresh-token",
		InviteToken:   "invite-token",
	}}, login.inputs)
}

func TestAppleSignInRefusesAnAppSignInItCannotVerify(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		configure func(*appleProviderStub, *appleLoginStub)
		wantErr   error
	}{
		{name: "unverifiable identity token", configure: func(provider *appleProviderStub, _ *appleLoginStub) {
			provider.nativeErr = applegateway.ErrInvalidSignature
		}, wantErr: applegateway.ErrInvalidSignature},
		{name: "signup closed", configure: func(provider *appleProviderStub, login *appleLoginStub) {
			provider.nativeIdentity = applegateway.Identity{Subject: "apple-subject"}
			login.err = fmt.Errorf("authorize signup: %w", domainuser.ErrSignupClosed)
		}, wantErr: domainuser.ErrSignupClosed},
		{name: "empty session token", configure: func(provider *appleProviderStub, _ *appleLoginStub) {
			provider.nativeIdentity = applegateway.Identity{Subject: "apple-subject"}
		}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			provider := &appleProviderStub{configured: true}
			login := &appleLoginStub{}
			tt.configure(provider, login)
			signIn := testAppleSignIn(provider, login)

			_, err := signIn.CompleteMobile(t.Context(), appleMobileSignInRequest{
				IdentityToken:     "identity-token",
				AuthorizationCode: "authorization-code",
				Nonce:             "raw-nonce",
			})
			if tt.wantErr == nil {
				require.Error(t, err)
				return
			}
			require.ErrorIs(t, err, tt.wantErr)
		})
	}
}

func TestAppleDisplayNameOf(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		profile string
		want    string
	}{
		{name: "both names", profile: `{"name":{"firstName":"Ada","lastName":"Lovelace"}}`, want: "Ada Lovelace"},
		{name: "first name only", profile: `{"name":{"firstName":"Ada","lastName":""}}`, want: "Ada"},
		{name: "absent profile", profile: "", want: ""},
		{name: "unreadable profile", profile: "{", want: ""},
		{name: "over the name limit", profile: `{"name":{"firstName":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}`, want: strings.Repeat("a", applePersonNameMaxLength)},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			require.Equal(t, tt.want, appleDisplayNameOf(tt.profile))
		})
	}
}

func testAppleSignIn(provider appleIdentityProvider, login appleLogin) *appleSignIn {
	return &appleSignIn{
		failureRedirect: "https://app.example.test/auth/callback",
		generateNonce:   okAppleNonce(),
		generateState:   okAppleState(),
		login:           login,
		provider:        provider,
		stateStore:      newOAuthStateStore(time.Minute),
		successRedirect: "https://app.example.test/auth/callback",
	}
}

func okAppleNonce() func() (string, error) {
	return func() (string, error) { return "apple-nonce", nil }
}

func okAppleState() func() (string, error) {
	return func() (string, error) { return "apple-state", nil }
}

func requireAppleFailureRedirect(t *testing.T, target string) {
	t.Helper()

	parsedTarget, err := url.Parse(target)
	require.NoError(t, err)
	require.Equal(t, "apple_auth_failed", parsedTarget.Query().Get("error"))
	require.Empty(t, parsedTarget.Query().Get("sessionToken"))
}
