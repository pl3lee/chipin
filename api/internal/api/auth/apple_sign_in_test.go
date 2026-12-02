package auth

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestAppleSignInCompletesTheWebProtocol(t *testing.T) {
	t.Parallel()

	var authorizationInputs []applegateway.AuthorizationInput
	var webInputs []applegateway.WebSignInInput
	var loginInputs []authservice.LoginWithAppleInput

	provider := newAppleIdentityProviderMock(t)
	provider.EXPECT().Configured().Return(true).Once()
	provider.EXPECT().
		AuthorizationURL(mock.Anything).
		Run(func(input applegateway.AuthorizationInput) {
			authorizationInputs = append(authorizationInputs, input)
		}).
		Return("https://appleid.example.test/auth/authorize?state=apple-state").
		Once()
	provider.EXPECT().
		CompleteWebSignIn(mock.Anything, mock.Anything).
		Run(func(_ context.Context, input applegateway.WebSignInInput) {
			webInputs = append(webInputs, input)
		}).
		Return(applegateway.Identity{
			Subject:       "apple-subject",
			Email:         "person@example.test",
			EmailVerified: true,
			ClientID:      "app.chipin.web",
			RefreshToken:  "refresh-token",
		}, nil).
		Once()

	login := newAppleLoginMock(t)
	login.EXPECT().
		LoginWithApple(mock.Anything, mock.Anything).
		Run(func(_ context.Context, input authservice.LoginWithAppleInput) {
			loginInputs = append(loginInputs, input)
		}).
		Return(authservice.LoginWithAppleOutput{SessionToken: "session token/+"}, nil).
		Once()

	signIn := testAppleSignIn(provider, login)

	require.Equal(t,
		"https://appleid.example.test/auth/authorize?state=apple-state",
		signIn.Begin(appleSignInStart{WebState: "return / dashboard", Invite: "invite-token"}),
	)
	require.Empty(t, cmp.Diff(
		[]applegateway.AuthorizationInput{{Nonce: "apple-nonce", State: "apple-state"}},
		authorizationInputs,
	))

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

	require.Empty(t, cmp.Diff(
		[]applegateway.WebSignInInput{{Code: "authorization-code", Nonce: "apple-nonce"}},
		webInputs,
	))
	require.Empty(t, cmp.Diff([]authservice.LoginWithAppleInput{{
		AppleSubject:  "apple-subject",
		Email:         "person@example.test",
		EmailVerified: true,
		Name:          "Ada Lovelace",
		ClientID:      "app.chipin.web",
		RefreshToken:  "refresh-token",
		InviteToken:   "invite-token",
	}}, loginInputs))

	// The state is one-time: the replay never reaches Apple or the login.
	requireAppleFailureRedirect(t, signIn.Complete(t.Context(), appleSignInCallback{Code: "replay", State: "apple-state"}))
}

func TestAppleSignInRejectsCallbacksItCannotBindToItsOwnRequest(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		callback  appleSignInCallback
		configure func(*appleIdentityProviderMock, *appleLoginMock)
	}{
		{name: "unknown state", callback: appleSignInCallback{Code: "code", State: "other-state"}},
		{name: "provider denial", callback: appleSignInCallback{State: "apple-state", Error: "user_cancelled_authorize"}},
		{name: "missing code", callback: appleSignInCallback{State: "apple-state"}},
		{
			name:     "code exchange or identity token failure",
			callback: appleSignInCallback{Code: "code", State: "apple-state"},
			configure: func(provider *appleIdentityProviderMock, _ *appleLoginMock) {
				provider.EXPECT().
					CompleteWebSignIn(mock.Anything, mock.Anything).
					Return(applegateway.Identity{}, errors.New("invalid signature")).
					Once()
			},
		},
		{
			name:     "application login failure",
			callback: appleSignInCallback{Code: "code", State: "apple-state"},
			configure: func(provider *appleIdentityProviderMock, login *appleLoginMock) {
				provider.EXPECT().
					CompleteWebSignIn(mock.Anything, mock.Anything).
					Return(applegateway.Identity{Subject: "apple-subject"}, nil).
					Once()
				login.EXPECT().
					LoginWithApple(mock.Anything, mock.Anything).
					Return(authservice.LoginWithAppleOutput{}, errors.New("login failed")).
					Once()
			},
		},
		{
			name:     "empty session token",
			callback: appleSignInCallback{Code: "code", State: "apple-state"},
			configure: func(provider *appleIdentityProviderMock, login *appleLoginMock) {
				provider.EXPECT().
					CompleteWebSignIn(mock.Anything, mock.Anything).
					Return(applegateway.Identity{Subject: "apple-subject"}, nil).
					Once()
				login.EXPECT().
					LoginWithApple(mock.Anything, mock.Anything).
					Return(authservice.LoginWithAppleOutput{}, nil).
					Once()
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			provider := newAppleIdentityProviderMock(t)
			provider.EXPECT().Configured().Return(true).Once()
			provider.EXPECT().
				AuthorizationURL(mock.Anything).
				Return("https://appleid.example.test/auth/authorize").
				Once()
			login := newAppleLoginMock(t)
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

	provider := newAppleIdentityProviderMock(t)
	provider.EXPECT().Configured().Return(true).Once()
	provider.EXPECT().
		AuthorizationURL(mock.Anything).
		Return("https://appleid.example.test/auth/authorize").
		Once()
	provider.EXPECT().
		CompleteWebSignIn(mock.Anything, mock.Anything).
		Return(applegateway.Identity{Subject: "apple-subject"}, nil).
		Once()

	login := newAppleLoginMock(t)
	login.EXPECT().
		LoginWithApple(mock.Anything, mock.Anything).
		Return(authservice.LoginWithAppleOutput{}, fmt.Errorf("authorize signup: %w", domainuser.ErrSignupClosed)).
		Once()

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

			provider := newAppleIdentityProviderMock(t)
			provider.EXPECT().Configured().Return(tt.configured).Once()

			signIn := testAppleSignIn(provider, newAppleLoginMock(t))
			signIn.generateNonce = tt.generateNonce
			signIn.generateState = tt.generateState

			requireAppleFailureRedirect(t, signIn.Begin(appleSignInStart{WebState: "web-state"}))
		})
	}
}

func TestAppleSignInCompletesTheAppProtocol(t *testing.T) {
	t.Parallel()

	var nativeInputs []applegateway.NativeSignInInput
	var loginInputs []authservice.LoginWithAppleInput

	provider := newAppleIdentityProviderMock(t)
	provider.EXPECT().
		CompleteNativeSignIn(mock.Anything, mock.Anything).
		Run(func(_ context.Context, input applegateway.NativeSignInInput) {
			nativeInputs = append(nativeInputs, input)
		}).
		Return(applegateway.Identity{
			Subject:       "apple-subject",
			Email:         "person@example.test",
			EmailVerified: true,
			ClientID:      "app.chipin.mobile",
			RefreshToken:  "refresh-token",
		}, nil).
		Once()

	login := newAppleLoginMock(t)
	login.EXPECT().
		LoginWithApple(mock.Anything, mock.Anything).
		Run(func(_ context.Context, input authservice.LoginWithAppleInput) {
			loginInputs = append(loginInputs, input)
		}).
		Return(authservice.LoginWithAppleOutput{SessionToken: "session-token"}, nil).
		Once()

	signIn := testAppleSignIn(provider, login)

	result, err := signIn.CompleteMobile(t.Context(), appleMobileSignInRequest{
		IdentityToken:     "identity-token",
		AuthorizationCode: "authorization-code",
		Nonce:             "raw-nonce",
		Name:              " Ada Lovelace ",
		Invite:            "invite-token",
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(appleSignInResult{SessionToken: "session-token"}, result))
	require.Empty(t, cmp.Diff([]applegateway.NativeSignInInput{{
		Code:          "authorization-code",
		IdentityToken: "identity-token",
		RawNonce:      "raw-nonce",
	}}, nativeInputs))
	require.Empty(t, cmp.Diff([]authservice.LoginWithAppleInput{{
		AppleSubject:  "apple-subject",
		Email:         "person@example.test",
		EmailVerified: true,
		Name:          "Ada Lovelace",
		ClientID:      "app.chipin.mobile",
		RefreshToken:  "refresh-token",
		InviteToken:   "invite-token",
	}}, loginInputs))
}

func TestAppleSignInRefusesAnAppSignInItCannotVerify(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		configure func(*appleIdentityProviderMock, *appleLoginMock)
		wantErr   error
	}{
		{
			name: "unverifiable identity token",
			configure: func(provider *appleIdentityProviderMock, _ *appleLoginMock) {
				provider.EXPECT().
					CompleteNativeSignIn(mock.Anything, mock.Anything).
					Return(applegateway.Identity{}, applegateway.ErrInvalidSignature).
					Once()
			},
			wantErr: applegateway.ErrInvalidSignature,
		},
		{
			name: "signup closed",
			configure: func(provider *appleIdentityProviderMock, login *appleLoginMock) {
				provider.EXPECT().
					CompleteNativeSignIn(mock.Anything, mock.Anything).
					Return(applegateway.Identity{Subject: "apple-subject"}, nil).
					Once()
				login.EXPECT().
					LoginWithApple(mock.Anything, mock.Anything).
					Return(authservice.LoginWithAppleOutput{}, fmt.Errorf("authorize signup: %w", domainuser.ErrSignupClosed)).
					Once()
			},
			wantErr: domainuser.ErrSignupClosed,
		},
		{
			name: "empty session token",
			configure: func(provider *appleIdentityProviderMock, login *appleLoginMock) {
				provider.EXPECT().
					CompleteNativeSignIn(mock.Anything, mock.Anything).
					Return(applegateway.Identity{Subject: "apple-subject"}, nil).
					Once()
				login.EXPECT().
					LoginWithApple(mock.Anything, mock.Anything).
					Return(authservice.LoginWithAppleOutput{}, nil).
					Once()
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			provider := newAppleIdentityProviderMock(t)
			login := newAppleLoginMock(t)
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
		{
			name:    "a short name with wide characters",
			profile: `{"name":{"firstName":"` + strings.Repeat("李", 30) + `"}}`,
			want:    strings.Repeat("李", 30),
		},
		{
			name:    "a name over the limit in wide characters",
			profile: `{"name":{"firstName":"` + strings.Repeat("李", 100) + `"}}`,
			want:    strings.Repeat("李", applePersonNameMaxLength),
		},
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
		settingsBase:    "https://app.example.test/app/settings",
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
