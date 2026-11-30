package apple_test

import (
	"errors"
	"strings"
	"testing"
	"time"

	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	"github.com/pl3lee/chipin/api/internal/testutil/applefake"
	"github.com/stretchr/testify/require"
)

const (
	testBundleID    = "app.chipin.mobile"
	testServicesID  = "app.chipin.web"
	testRedirectURL = "https://chipin.example.test/api/auth/apple/callback"
	testTeamID      = "TEAM123456"
	testKeyID       = "KEY1234567"
)

func TestClientCompleteWebSignInVerifiesIdentityAndKeepsTheRefreshToken(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.ExpectCode("authorization-code", applefake.Identity{
		Email:         "person@example.test",
		EmailVerified: true,
		Nonce:         "web-nonce",
		Subject:       "apple-subject",
	})
	client := newTestClient(fake.URL, privateKeyPEM)

	identity, err := client.CompleteWebSignIn(t.Context(), applegateway.WebSignInInput{
		Code:  "authorization-code",
		Nonce: "web-nonce",
	})
	require.NoError(t, err)
	require.Equal(t, applegateway.Identity{
		Subject:       "apple-subject",
		Email:         "person@example.test",
		EmailVerified: true,
		ClientID:      testServicesID,
		RefreshToken:  "refresh-apple-subject",
	}, identity)
	require.Equal(t, []applefake.TokenRequest{{
		ClientID:     testServicesID,
		ClientSecret: fake.TokenRequests()[0].ClientSecret,
		Code:         "authorization-code",
		RedirectURI:  testRedirectURL,
	}}, fake.TokenRequests())
}

func TestClientCompleteNativeSignInHashesTheRawNonce(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.ExpectCode("authorization-code", applefake.Identity{
		Nonce:   applegateway.HashNonce("raw-nonce"),
		Subject: "apple-subject",
	})
	client := newTestClient(fake.URL, privateKeyPEM)
	identityToken := fake.IdentityToken(applefake.Identity{
		Nonce:   applegateway.HashNonce("raw-nonce"),
		Subject: "apple-subject",
	})

	identity, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code:          "authorization-code",
		IdentityToken: identityToken,
		RawNonce:      "raw-nonce",
	})
	require.NoError(t, err)
	require.Equal(t, "apple-subject", identity.Subject)
	require.Equal(t, testBundleID, identity.ClientID)
	require.Equal(t, "refresh-apple-subject", identity.RefreshToken)
	require.Empty(t, fake.TokenRequests()[0].RedirectURI)
}

func TestClientRefusesAnAuthorizationCodeForAnotherIdentity(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.ExpectCode("authorization-code", applefake.Identity{
		Nonce:   applegateway.HashNonce("raw-nonce"),
		Subject: "somebody-else",
	})
	client := newTestClient(fake.URL, privateKeyPEM)

	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code: "authorization-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{
			Nonce:   applegateway.HashNonce("raw-nonce"),
			Subject: "apple-subject",
		}),
		RawNonce: "raw-nonce",
	})
	require.ErrorIs(t, err, applegateway.ErrIdentityMismatch)
	require.Len(t, fake.TokenRequests(), 1)
}

func TestClientAcceptsAnExchangedTokenWithoutANonce(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.ExpectCode("authorization-code", applefake.Identity{Subject: "apple-subject"})
	client := newTestClient(fake.URL, privateKeyPEM)

	identity, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code: "authorization-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{
			Nonce:   applegateway.HashNonce("raw-nonce"),
			Subject: "apple-subject",
		}),
		RawNonce: "raw-nonce",
	})
	require.NoError(t, err)
	require.Equal(t, "apple-subject", identity.Subject)
	require.Equal(t, "refresh-apple-subject", identity.RefreshToken)
}

func TestClientRefusesAnExchangedTokenWithAnotherSignInsNonce(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.ExpectCode("authorization-code", applefake.Identity{
		Nonce:   applegateway.HashNonce("other-nonce"),
		Subject: "apple-subject",
	})
	client := newTestClient(fake.URL, privateKeyPEM)

	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code: "authorization-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{
			Nonce:   applegateway.HashNonce("raw-nonce"),
			Subject: "apple-subject",
		}),
		RawNonce: "raw-nonce",
	})
	require.ErrorIs(t, err, applegateway.ErrInvalidNonce)
}

func TestClientIgnoresPublishedKeysItCannotVerifyWith(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.PublishUnsupportedKey(t)
	fake.ExpectCode("authorization-code", applefake.Identity{
		Email:         "person@example.test",
		EmailVerified: true,
		Nonce:         "web-nonce",
		Subject:       "apple-subject",
	})
	client := newTestClient(fake.URL, privateKeyPEM)

	identity, err := client.CompleteWebSignIn(t.Context(), applegateway.WebSignInInput{
		Code:  "authorization-code",
		Nonce: "web-nonce",
	})
	require.NoError(t, err)
	require.Equal(t, "apple-subject", identity.Subject)
}

func TestClientRefusesIdentityTokensThatDoNotProveThisSignIn(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		identity applefake.Identity
		nonce    string
		wantErr  error
	}{
		{name: "wrong audience", identity: applefake.Identity{Audience: "app.other", Nonce: applegateway.HashNonce("raw-nonce")}, nonce: "raw-nonce", wantErr: applegateway.ErrInvalidAudience},
		{name: "wrong issuer", identity: applefake.Identity{Issuer: "https://appleid.apple.com.example", Nonce: applegateway.HashNonce("raw-nonce")}, nonce: "raw-nonce", wantErr: applegateway.ErrInvalidIssuer},
		{name: "expired", identity: applefake.Identity{ExpiresAt: time.Now().Add(-time.Minute), Nonce: applegateway.HashNonce("raw-nonce")}, nonce: "raw-nonce", wantErr: applegateway.ErrExpiredToken},
		{name: "signed by a key Apple does not publish", identity: applefake.Identity{SignWithForeignKey: true, Nonce: applegateway.HashNonce("raw-nonce")}, nonce: "raw-nonce", wantErr: applegateway.ErrInvalidSignature},
		{name: "nonce for another sign-in", identity: applefake.Identity{Nonce: applegateway.HashNonce("other-nonce")}, nonce: "raw-nonce", wantErr: applegateway.ErrInvalidNonce},
		{name: "no nonce", identity: applefake.Identity{}, nonce: "raw-nonce", wantErr: applegateway.ErrInvalidNonce},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
			client := newTestClient(fake.URL, privateKeyPEM)

			_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
				Code:          "authorization-code",
				IdentityToken: fake.IdentityToken(tt.identity),
				RawNonce:      tt.nonce,
			})
			require.ErrorIs(t, err, tt.wantErr)
			require.Empty(t, fake.TokenRequests())
		})
	}
}

func TestClientRefusesSignInsWithoutAConfiguredNonceOrKey(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)
	identityToken := fake.IdentityToken(applefake.Identity{Nonce: applegateway.HashNonce("raw-nonce")})

	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{Code: "code", IdentityToken: identityToken})
	require.ErrorIs(t, err, applegateway.ErrMissingNonce)

	_, err = client.CompleteWebSignIn(t.Context(), applegateway.WebSignInInput{Code: "code"})
	require.ErrorIs(t, err, applegateway.ErrMissingNonce)

	unconfigured := applegateway.NewClient(applegateway.Config{})
	require.False(t, unconfigured.Configured())
	_, err = unconfigured.CompleteWebSignIn(t.Context(), applegateway.WebSignInInput{Code: "code", Nonce: "nonce"})
	require.ErrorIs(t, err, applegateway.ErrUnconfigured)
}

func TestClientRefusesAClientSecretAppleRejects(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	fake.ExpectCode("authorization-code", applefake.Identity{Nonce: "web-nonce", Subject: "apple-subject"})
	client := newTestClient(fake.URL, privateKeyPEM)
	fake.ClientSecretError = true

	_, err := client.CompleteWebSignIn(t.Context(), applegateway.WebSignInInput{Code: "authorization-code", Nonce: "web-nonce"})
	require.ErrorIs(t, err, applegateway.ErrProviderFailure)
}

func TestClientReportsARefusedAuthorizationCodeAsInvalidGrant(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)

	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code:          "used-or-expired-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{Nonce: applegateway.HashNonce("raw-nonce"), Subject: "apple-subject"}),
		RawNonce:      "raw-nonce",
	})
	require.ErrorIs(t, err, applegateway.ErrInvalidGrant)
	require.Len(t, fake.TokenRequests(), 1)
}

func TestClientReportsAnEmptyAuthorizationCodeAsInvalidGrant(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)

	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code:          "",
		IdentityToken: fake.IdentityToken(applefake.Identity{Nonce: applegateway.HashNonce("raw-nonce"), Subject: "apple-subject"}),
		RawNonce:      "raw-nonce",
	})
	require.ErrorIs(t, err, applegateway.ErrInvalidGrant)
	require.Empty(t, fake.TokenRequests())
}

func TestClientRevokesRefreshTokensAtApple(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)

	require.NoError(t, client.RevokeRefreshToken(t.Context(), testServicesID, "refresh-token"))
	require.Len(t, fake.Revocations(), 1)
	require.Equal(t, "refresh-token", fake.Revocations()[0].Token)
	require.Equal(t, testServicesID, fake.Revocations()[0].ClientID)
	require.Equal(t, "refresh_token", fake.Revocations()[0].TokenType)

	require.NoError(t, client.RevokeRefreshToken(t.Context(), "", ""))
	require.Len(t, fake.Revocations(), 1)
}

func TestClientReportsAnUnusablePrivateKey(t *testing.T) {
	t.Parallel()

	client := applegateway.NewClient(applegateway.Config{
		BundleID:      testBundleID,
		KeyID:         testKeyID,
		PrivateKeyPEM: "not a key",
		RedirectURL:   testRedirectURL,
		ServicesID:    testServicesID,
		TeamID:        testTeamID,
	})
	require.False(t, client.Configured())
	require.ErrorContains(t, client.ConfigError(), "apple private key is not PEM")
}

func TestClientAuthorizationURLAsksAppleToPostTheCodeBack(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)

	target := client.AuthorizationURL(applegateway.AuthorizationInput{Nonce: "nonce-1", State: "state-1"})
	require.True(t, strings.HasPrefix(target, fake.URL+"/auth/authorize?"))
	require.Contains(t, target, "client_id="+testServicesID)
	require.Contains(t, target, "redirect_uri=https%3A%2F%2Fchipin.example.test%2Fapi%2Fauth%2Fapple%2Fcallback")
	require.Contains(t, target, "response_mode=form_post")
	require.Contains(t, target, "response_type=code")
	require.Contains(t, target, "scope=name+email")
	require.Contains(t, target, "state=state-1")
	require.Contains(t, target, "nonce=nonce-1")
}

func TestClientRefetchesKeysWhenAppleRotatesThem(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)

	// The first token caches the key set Apple published at the time.
	fake.ExpectCode("authorization-code", applefake.Identity{
		Nonce:   applegateway.HashNonce("raw-nonce"),
		Subject: "apple-subject",
	})
	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code:          "authorization-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{Nonce: applegateway.HashNonce("raw-nonce"), Subject: "apple-subject"}),
		RawNonce:      "raw-nonce",
	})
	require.NoError(t, err)

	// After a rotation the token is signed by a key the cache has never seen, so
	// the unknown key id has to refetch before it can verify.
	fake.RotateKeys(t)
	_, err = client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code:          "authorization-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{Nonce: applegateway.HashNonce("raw-nonce"), Subject: "apple-subject"}),
		RawNonce:      "raw-nonce",
	})
	require.NoError(t, err)
}

func TestClientRefusesATokenSignedWithAKeyAppleDoesNotPublish(t *testing.T) {
	t.Parallel()

	fake, privateKeyPEM := applefake.New(t, applefake.Options{BundleID: testBundleID, ServicesID: testServicesID})
	client := newTestClient(fake.URL, privateKeyPEM)

	_, err := client.CompleteNativeSignIn(t.Context(), applegateway.NativeSignInInput{
		Code: "authorization-code",
		IdentityToken: fake.IdentityToken(applefake.Identity{
			KeyID:   "apple-signing-key-unknown",
			Nonce:   applegateway.HashNonce("raw-nonce"),
			Subject: "apple-subject",
		}),
		RawNonce: "raw-nonce",
	})
	require.ErrorIs(t, err, applegateway.ErrUnknownKeyID)
}

func newTestClient(baseURL string, privateKeyPEM string) *applegateway.Client {
	return applegateway.NewClient(applegateway.Config{
		BaseURL:       baseURL,
		BundleID:      testBundleID,
		KeyID:         testKeyID,
		PrivateKeyPEM: privateKeyPEM,
		RedirectURL:   testRedirectURL,
		ServicesID:    testServicesID,
		TeamID:        testTeamID,
	})
}

var _ = errors.Is
