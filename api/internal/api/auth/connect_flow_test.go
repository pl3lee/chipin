package auth

import (
	"net/url"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
)

const (
	connectTestIntentID = "0195df03-b401-7000-8000-0000000f0011"
	connectTestUserID   = "0195df03-b401-7000-8000-0000000f0012"
	connectTestCode     = "connect-test-code"
)

func mustParseUUID(t *testing.T, value string) uuid.UUID {
	t.Helper()

	parsed, err := uuid.Parse(value)
	require.NoError(t, err)

	return parsed
}

func connectExpectations(t *testing.T, connector *SignInMethodServiceMock, provider domainidentity.Provider) {
	t.Helper()

	connector.EXPECT().
		ConsumeConnect(mock.Anything, signinmethodservice.ConsumeConnectInput{
			IntentID: mustParseUUID(t, connectTestIntentID),
			Provider: provider,
		}).
		Return(signinmethodservice.ConsumeConnectOutput{Intent: domainidentity.ConnectIntent{
			ID:       mustParseUUID(t, connectTestIntentID),
			Provider: provider,
			UserID:   mustParseUUID(t, connectTestUserID),
		}}, nil).
		Once()
	connector.EXPECT().
		HoldConnect(mock.Anything, mock.MatchedBy(func(input signinmethodservice.HoldConnectInput) bool {
			return input.Intent.UserID == mustParseUUID(t, connectTestUserID) && input.Identity.Provider == provider
		})).
		Return(signinmethodservice.HoldConnectOutput{Code: connectTestCode}, nil).
		Once()
}

func TestGoogleConnectHoldsTheIdentityAndReturnsToSettings(t *testing.T) {
	t.Parallel()

	store := newOAuthStateStore(time.Minute)
	provider := &googleProviderStub{
		configured: true,
		identity: googleIdentity{
			Email:              "person@example.com",
			EmailAuthoritative: true,
			EmailVerified:      true,
			Subject:            "google-subject",
		},
	}
	login := &googleLoginStub{}
	connector := NewSignInMethodServiceMock(t)
	connectExpectations(t, connector, domainidentity.ProviderGoogle)

	signIn := testGoogleSignIn(provider, login, store)
	signIn.connect = connector

	target := signIn.BeginConnect(connectStart{intent: connectRequest{
		intentID: mustParseUUID(t, connectTestIntentID),
		provider: domainidentity.ProviderGoogle,
	}})

	require.Equal(t, "/app/settings?connect_code="+connectTestCode, signIn.Complete(t.Context(), googleSignInCallback{
		Code:  "authorization-code",
		State: stateFromProviderURL(t, target),
	}))
	require.Empty(t, login.inputs, "a connect must not sign anyone in")
}

func TestGoogleConnectReturnsToTheAppWithTheCode(t *testing.T) {
	t.Parallel()

	store := newOAuthStateStore(time.Minute)
	provider := &googleProviderStub{configured: true, identity: googleIdentity{Subject: "google-subject"}}
	connector := NewSignInMethodServiceMock(t)
	connectExpectations(t, connector, domainidentity.ProviderGoogle)

	signIn := testGoogleSignIn(provider, &googleLoginStub{}, store)
	signIn.connect = connector

	target := signIn.BeginConnect(connectStart{intent: connectRequest{
		appRedirect: "chipin://sign-in",
		appState:    "app-state",
		intentID:    mustParseUUID(t, connectTestIntentID),
		provider:    domainidentity.ProviderGoogle,
	}})

	parsed, err := url.Parse(signIn.Complete(t.Context(), googleSignInCallback{
		Code:  "authorization-code",
		State: stateFromProviderURL(t, target),
	}))
	require.NoError(t, err)
	require.Equal(t, "chipin", parsed.Scheme)
	require.Equal(t, "sign-in", parsed.Host)
	require.Equal(t, connectTestCode, parsed.Query().Get("connect_code"))
	require.Equal(t, "app-state", parsed.Query().Get("state"))
}

func TestGoogleConnectWithADeadIntentNeverReachesTheProvider(t *testing.T) {
	t.Parallel()

	store := newOAuthStateStore(time.Minute)
	provider := &googleProviderStub{configured: true, identity: googleIdentity{Subject: "google-subject"}}
	connector := NewSignInMethodServiceMock(t)
	// The intent expired or was used before the callback arrived.
	connector.EXPECT().
		ConsumeConnect(mock.Anything, mock.Anything).
		Return(signinmethodservice.ConsumeConnectOutput{}, domainidentity.ErrConnectIntentNotFound).
		Once()

	signIn := testGoogleSignIn(provider, &googleLoginStub{}, store)
	signIn.connect = connector

	target := signIn.BeginConnect(connectStart{intent: connectRequest{
		intentID: mustParseUUID(t, connectTestIntentID),
		provider: domainidentity.ProviderGoogle,
	}})

	require.Equal(t, "/app/settings?connect=connect_expired", signIn.Complete(t.Context(), googleSignInCallback{
		Code:  "authorization-code",
		State: stateFromProviderURL(t, target),
	}))
	require.Empty(t, provider.exchangeCodes, "an expired intent must not reach the provider")
}

func TestGoogleConnectWithoutAStateConnectsNothing(t *testing.T) {
	t.Parallel()

	provider := &googleProviderStub{configured: true, identity: googleIdentity{Subject: "google-subject"}}
	connector := NewSignInMethodServiceMock(t)
	signIn := testGoogleSignIn(provider, &googleLoginStub{}, newOAuthStateStore(time.Minute))
	signIn.connect = connector

	target := signIn.Complete(t.Context(), googleSignInCallback{Code: "authorization-code", State: "another-browser-state"})

	require.Equal(t, "https://app.example.test/auth/callback?error=google_auth_failed", target)
	connector.AssertNotCalled(t, "ConsumeConnect", mock.Anything, mock.Anything)
	require.Empty(t, provider.exchangeCodes)
}

func TestAppleConnectVerifiesTheNonceOfTheConnectState(t *testing.T) {
	t.Parallel()

	provider := newAppleIdentityProviderMock(t)
	provider.EXPECT().Configured().Return(true).Once()
	provider.EXPECT().
		AuthorizationURL(applegateway.AuthorizationInput{Nonce: "apple-nonce", State: "apple-state"}).
		Return("https://appleid.example.test/auth/authorize?state=apple-state").
		Once()
	provider.EXPECT().
		CompleteWebSignIn(mock.Anything, applegateway.WebSignInInput{Code: "authorization-code", Nonce: "apple-nonce"}).
		Return(applegateway.Identity{
			ClientID:      "app.chipin.web",
			Email:         "person@example.com",
			EmailVerified: true,
			RefreshToken:  "refresh-token",
			Subject:       "apple-subject",
		}, nil).
		Once()

	connector := NewSignInMethodServiceMock(t)
	connector.EXPECT().
		ConsumeConnect(mock.Anything, signinmethodservice.ConsumeConnectInput{
			IntentID: mustParseUUID(t, connectTestIntentID),
			Provider: domainidentity.ProviderApple,
		}).
		Return(signinmethodservice.ConsumeConnectOutput{Intent: domainidentity.ConnectIntent{
			ID:       mustParseUUID(t, connectTestIntentID),
			Provider: domainidentity.ProviderApple,
			UserID:   mustParseUUID(t, connectTestUserID),
		}}, nil).
		Once()
	connector.EXPECT().
		HoldConnect(mock.Anything, signinmethodservice.HoldConnectInput{
			Intent: domainidentity.ConnectIntent{
				ID:       mustParseUUID(t, connectTestIntentID),
				Provider: domainidentity.ProviderApple,
				UserID:   mustParseUUID(t, connectTestUserID),
			},
			Identity: domainidentity.Identity{
				ClientID:           "app.chipin.web",
				Email:              "person@example.com",
				EmailAuthoritative: true,
				EmailVerified:      true,
				Provider:           domainidentity.ProviderApple,
				RefreshToken:       "refresh-token",
				Subject:            "apple-subject",
			},
		}).
		Return(signinmethodservice.HoldConnectOutput{Code: connectTestCode}, nil).
		Once()

	signIn := testAppleSignIn(provider, newAppleLoginMock(t))
	signIn.connect = connector

	require.Equal(t, "https://appleid.example.test/auth/authorize?state=apple-state", signIn.BeginConnect(connectStart{intent: connectRequest{
		intentID: mustParseUUID(t, connectTestIntentID),
		provider: domainidentity.ProviderApple,
	}}))
	require.Equal(t, "/app/settings?connect_code="+connectTestCode, signIn.Complete(t.Context(), appleSignInCallback{
		Code:  "authorization-code",
		State: "apple-state",
	}))
}

func stateFromProviderURL(t *testing.T, target string) string {
	t.Helper()

	parsed, err := url.Parse(target)
	require.NoError(t, err)
	state := parsed.Query().Get("state")
	require.NotEmpty(t, state)

	return state
}
