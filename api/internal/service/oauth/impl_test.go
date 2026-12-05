package oauth

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"github.com/pl3lee/chipin/api/internal/gateway/clientdocument"
)

type oauthHarness struct {
	clients   *ClientRepositoryMock
	grants    *GrantRepositoryMock
	tokens    *TokenRepositoryMock
	requests  *AuthorizationRequestRepositoryMock
	codes     *AuthorizationCodeRepositoryMock
	devices   *DeviceRepositoryMock
	documents *DocumentGatewayMock
	service   *OAuthServiceImpl
}

func newHarness(t *testing.T) *oauthHarness {
	t.Helper()

	h := &oauthHarness{
		clients:   &ClientRepositoryMock{},
		grants:    &GrantRepositoryMock{},
		tokens:    &TokenRepositoryMock{},
		requests:  &AuthorizationRequestRepositoryMock{},
		codes:     &AuthorizationCodeRepositoryMock{},
		devices:   &DeviceRepositoryMock{},
		documents: &DocumentGatewayMock{},
	}
	h.service = NewOAuthService(h.clients, h.grants, h.tokens, h.requests, h.codes, h.devices, h.documents,
		"https://chipin.example", time.Hour, 90*24*time.Hour)

	return h
}

func (h *oauthHarness) recordClients() {
	h.clients.On("UpsertClient", mock.Anything, mock.Anything).
		Return(func(_ context.Context, input domainoauth.Client) domainoauth.Client { return input }, nil)
}

func registeredClient(t *testing.T, redirectURIs ...string) domainoauth.Client {
	t.Helper()

	return domainoauth.Client{
		ID:           domainoauth.ClientIDPrefix + "abc",
		Kind:         domainoauth.ClientKindRegistered,
		Name:         "Claude Code",
		RedirectURIs: redirectURIs,
		GrantTypes:   []string{domainoauth.GrantTypeAuthorizationCode, domainoauth.GrantTypeRefreshToken},
		IssuedAt:     time.Now().UTC(),
	}
}

func TestRegisterClientRefusesMetadataChipInCannotHonour(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input RegisterClientInput
		want  error
	}{
		{
			name:  "missing name",
			input: RegisterClientInput{RedirectURIs: []string{"https://claude.ai/callback"}},
			want:  domainoauth.ErrInvalidClientMetadata,
		},
		{
			name:  "name too long",
			input: RegisterClientInput{Name: string(make([]byte, 101))},
			want:  domainoauth.ErrInvalidClientMetadata,
		},
		{
			name:  "secret auth method",
			input: RegisterClientInput{Name: "Bad", RedirectURIs: []string{"https://bad.example/callback"}, TokenEndpointAuthMethod: "client_secret_post"},
			want:  domainoauth.ErrInvalidClientMetadata,
		},
		{
			name:  "javascript redirect",
			input: RegisterClientInput{Name: "Bad", RedirectURIs: []string{"javascript:alert(1)"}},
			want:  domainoauth.ErrInvalidRedirectURI,
		},
		{
			name:  "code grant without a redirect",
			input: RegisterClientInput{Name: "Bad"},
			want:  domainoauth.ErrInvalidRedirectURI,
		},
		{
			name:  "unsupported grant",
			input: RegisterClientInput{Name: "Bad", RedirectURIs: []string{"https://bad.example/callback"}, GrantTypes: []string{"password"}},
			want:  domainoauth.ErrInvalidClientMetadata,
		},
		{
			name:  "too many redirects",
			input: RegisterClientInput{Name: "Bad", RedirectURIs: manyRedirectURIs(11)},
			want:  domainoauth.ErrInvalidRedirectURI,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			h := newHarness(t)

			_, err := h.service.RegisterClient(context.Background(), test.input)
			require.ErrorIs(t, err, test.want)
			h.clients.AssertNotCalled(t, "UpsertClient", mock.Anything, mock.Anything)
		})
	}
}

func manyRedirectURIs(count int) []string {
	uris := make([]string, 0, count)
	for i := 0; i < count; i++ {
		uris = append(uris, "https://claude.ai/callback/"+string(rune('a'+i)))
	}

	return uris
}

func TestRegisterClientStoresAPublicClient(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	h.recordClients()

	out, err := h.service.RegisterClient(context.Background(), RegisterClientInput{
		Name:         "Claude Code",
		RedirectURIs: []string{"https://claude.ai/callback"},
		ClientURI:    "https://claude.ai",
	})
	require.NoError(t, err)

	require.True(t, strings.HasPrefix(out.Client.ID, domainoauth.ClientIDPrefix))
	require.Equal(t, domainoauth.ClientKindRegistered, out.Client.Kind)
	require.Equal(t, "Claude Code", out.Client.Name)
	require.Equal(t, []string{"https://claude.ai/callback"}, out.Client.RedirectURIs)
	require.Equal(t, domainoauth.DefaultGrantTypes, out.Client.GrantTypes)
	require.NotNil(t, out.Client.URI)
	require.False(t, out.Client.IssuedAt.IsZero())
}

func TestRegisterClientLetsABrowserlessClientSayHowItConnects(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	h.recordClients()

	out, err := h.service.RegisterClient(context.Background(), RegisterClientInput{
		Name:       "ChipIn CLI",
		GrantTypes: []string{domainoauth.GrantTypeDeviceCode, domainoauth.GrantTypeRefreshToken, domainoauth.GrantTypeDeviceCode},
	})
	require.NoError(t, err)
	require.Equal(t, []string{domainoauth.GrantTypeDeviceCode, domainoauth.GrantTypeRefreshToken}, out.Client.GrantTypes)
	require.Empty(t, out.Client.RedirectURIs)
	require.False(t, out.Client.AllowsGrantType(domainoauth.GrantTypeAuthorizationCode))
}

func TestStartAuthorizationRefusesWhatTheClientCannotAsk(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		input  StartAuthorizationInput
		client domainoauth.Client
		want   error
	}{
		{
			name:  "redirect the client never registered",
			input: StartAuthorizationInput{RedirectURI: "https://elsewhere.example/callback", ResponseType: "code", CodeChallenge: challenge, CodeChallengeMethod: "S256"},
			want:  domainoauth.ErrRedirectURIMismatch,
		},
		{
			name:  "response type other than code",
			input: StartAuthorizationInput{RedirectURI: "https://claude.ai/callback", ResponseType: "token", CodeChallenge: challenge, CodeChallengeMethod: "S256"},
			want:  domainoauth.ErrUnsupportedResponseType,
		},
		{
			name:  "client without the code grant",
			input: StartAuthorizationInput{RedirectURI: "https://claude.ai/callback", ResponseType: "code", CodeChallenge: challenge, CodeChallengeMethod: "S256"},
			client: func() domainoauth.Client {
				client := registeredClient(t, "https://claude.ai/callback")
				client.GrantTypes = []string{domainoauth.GrantTypeDeviceCode}

				return client
			}(),
			want: domainoauth.ErrUnsupportedGrantType,
		},
		{
			name:  "plain pkce",
			input: StartAuthorizationInput{RedirectURI: "https://claude.ai/callback", ResponseType: "code", CodeChallenge: challenge, CodeChallengeMethod: "plain"},
			want:  domainoauth.ErrInvalidCodeChallenge,
		},
		{
			name:  "no challenge",
			input: StartAuthorizationInput{RedirectURI: "https://claude.ai/callback", ResponseType: "code", CodeChallengeMethod: "S256"},
			want:  domainoauth.ErrInvalidCodeChallenge,
		},
		{
			name:  "unknown scope",
			input: StartAuthorizationInput{RedirectURI: "https://claude.ai/callback", ResponseType: "code", CodeChallenge: challenge, CodeChallengeMethod: "S256", Scope: "api.admin"},
			want:  domainoauth.ErrInvalidScope,
		},
		{
			name:  "resource that is not this server",
			input: StartAuthorizationInput{RedirectURI: "https://claude.ai/callback", ResponseType: "code", CodeChallenge: challenge, CodeChallengeMethod: "S256", Resource: "https://other.example"},
			want:  domainoauth.ErrInvalidTarget,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			h := newHarness(t)
			client := test.client
			if client.ID == "" {
				client = registeredClient(t, "https://claude.ai/callback")
			}
			h.clients.On("GetClient", mock.Anything, client.ID).Return(client, nil)

			input := test.input
			input.ClientID = client.ID

			_, err := h.service.StartAuthorization(context.Background(), input)
			require.ErrorIs(t, err, test.want)
			h.requests.AssertNotCalled(t, "CreateAuthorizationRequest", mock.Anything, mock.Anything)
		})
	}
}

func TestStartAuthorizationKeepsTheRequestForTheConsentPage(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	client := registeredClient(t, "https://claude.ai/callback")
	h.clients.On("GetClient", mock.Anything, client.ID).Return(client, nil)
	h.requests.On("CreateAuthorizationRequest", mock.Anything, mock.Anything).
		Return(func(_ context.Context, input domainoauth.AuthorizationRequest) domainoauth.AuthorizationRequest {
			return input
		}, nil)

	out, err := h.service.StartAuthorization(context.Background(), StartAuthorizationInput{
		ClientID:            client.ID,
		RedirectURI:         "https://claude.ai/callback",
		ResponseType:        "code",
		CodeChallenge:       challenge,
		CodeChallengeMethod: "S256",
		Scope:               "api.read",
		State:               "state-1",
		Resource:            "https://chipin.example/mcp",
	})
	require.NoError(t, err)

	require.Equal(t, client.ID, out.Request.ClientID)
	require.Equal(t, "state-1", out.Request.State)
	require.Equal(t, "https://chipin.example/mcp", out.Request.Resource)
	require.Equal(t, []string{"api.read"}, out.Request.Scopes.List())
	require.WithinDuration(t, time.Now().Add(domainoauth.AuthorizationRequestTTL), out.Request.ExpiresAt, time.Minute)
}

func TestRefreshNarrowsTheScopeOfTheGrant(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	grant := activeGrant(t, domainoauth.ScopeRead, domainoauth.ScopeWrite)
	stored := activeRefreshToken(grant.ID)
	h.tokens.On("GetRefreshTokenByHash", mock.Anything, domainoauth.Hash(refreshRaw)).Return(stored, nil)
	h.grants.On("GetGrant", mock.Anything, grant.ID).Return(grant, nil)

	var narrowed domainoauth.Grant
	h.grants.On("UpdateGrantScope", mock.Anything, mock.Anything).
		Return(func(_ context.Context, input domainoauth.Grant) (domainoauth.Grant, error) {
			narrowed = input
			updated := grant
			updated.Scopes = input.Scopes

			return updated, nil
		}, nil)
	h.tokens.On("RotateRefreshToken", mock.Anything, mock.Anything).Return(nil)

	out, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: grant.ClientID, Scope: "api.read"})
	require.NoError(t, err)

	require.Equal(t, grant.ID, narrowed.ID)
	require.Equal(t, []string{"api.read"}, narrowed.Scopes.List())
	require.Equal(t, []string{"api.read"}, out.Scopes.List())
	require.True(t, domainoauth.IsAccessToken(out.AccessToken))
	require.True(t, domainoauth.IsRefreshToken(out.RefreshToken))
}

func TestRefreshRefusesToWidenOrCrossGrants(t *testing.T) {
	t.Parallel()

	t.Run("wider scope", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		grant := activeGrant(t, domainoauth.ScopeRead)
		h.tokens.On("GetRefreshTokenByHash", mock.Anything, mock.Anything).Return(activeRefreshToken(grant.ID), nil)
		h.grants.On("GetGrant", mock.Anything, grant.ID).Return(grant, nil)

		_, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: grant.ClientID, Scope: "api.read api.write"})
		require.ErrorIs(t, err, domainoauth.ErrInvalidScope)
		h.tokens.AssertNotCalled(t, "RotateRefreshToken", mock.Anything, mock.Anything)
	})

	t.Run("another client", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		grant := activeGrant(t, domainoauth.ScopeRead)
		h.tokens.On("GetRefreshTokenByHash", mock.Anything, mock.Anything).Return(activeRefreshToken(grant.ID), nil)
		h.grants.On("GetGrant", mock.Anything, grant.ID).Return(grant, nil)

		_, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: "cic_other"})
		require.ErrorIs(t, err, domainoauth.ErrInvalidGrant)
	})

	t.Run("revoked grant", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		grant := activeGrant(t, domainoauth.ScopeRead)
		revoked := time.Now().UTC()
		grant.RevokedAt = &revoked
		h.tokens.On("GetRefreshTokenByHash", mock.Anything, mock.Anything).Return(activeRefreshToken(grant.ID), nil)
		h.grants.On("GetGrant", mock.Anything, grant.ID).Return(grant, nil)

		_, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: grant.ClientID})
		require.ErrorIs(t, err, domainoauth.ErrInvalidGrant)
	})
}

func TestRefreshOfARotatedTokenEndsTheGrant(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	grant := activeGrant(t, domainoauth.ScopeRead)
	used := activeRefreshToken(grant.ID)
	rotatedAt := time.Now().UTC()
	used.RotatedAt = &rotatedAt
	h.tokens.On("GetRefreshTokenByHash", mock.Anything, mock.Anything).Return(used, nil)
	h.grants.On("RevokeGrant", mock.Anything, grant.ID, mock.Anything).Return(nil)
	h.grants.On("RevokeGrantTokens", mock.Anything, grant.ID, mock.Anything).Return(nil)

	_, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: grant.ClientID})
	require.ErrorIs(t, err, domainoauth.ErrInvalidGrant)
	h.grants.AssertCalled(t, "RevokeGrant", mock.Anything, grant.ID, mock.Anything)
	h.grants.AssertCalled(t, "RevokeGrantTokens", mock.Anything, grant.ID, mock.Anything)
	h.tokens.AssertNotCalled(t, "RotateRefreshToken", mock.Anything, mock.Anything)
}

func TestRevokeEndsTheGrantAndForgivesUnknownTokens(t *testing.T) {
	t.Parallel()

	t.Run("unknown token", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		h.tokens.On("GetAccessTokenByHash", mock.Anything, mock.Anything).Return(domainoauth.AccessToken{}, domainoauth.ErrInvalidToken)

		require.NoError(t, h.service.Revoke(context.Background(), "cia_unknown"))
		h.grants.AssertNotCalled(t, "RevokeGrant", mock.Anything, mock.Anything, mock.Anything)
	})

	t.Run("access token", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		grant := activeGrant(t, domainoauth.ScopeRead)
		h.tokens.On("GetAccessTokenByHash", mock.Anything, mock.Anything).Return(domainoauth.AccessToken{ID: uuid.New(), GrantID: grant.ID}, nil)
		h.grants.On("RevokeGrant", mock.Anything, grant.ID, mock.Anything).Return(nil)
		h.grants.On("RevokeGrantTokens", mock.Anything, grant.ID, mock.Anything).Return(nil)

		require.NoError(t, h.service.Revoke(context.Background(), accessRaw))
		h.grants.AssertCalled(t, "RevokeGrant", mock.Anything, grant.ID, mock.Anything)
	})

	t.Run("empty token", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)

		require.NoError(t, h.service.Revoke(context.Background(), "  "))
		h.tokens.AssertNotCalled(t, "GetAccessTokenByHash", mock.Anything, mock.Anything)
	})
}

func TestClientForIDFetchesAndCachesAMetadataDocument(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	documentURL := "https://cursor.example/client.json"
	h.clients.On("GetClient", mock.Anything, documentURL).Return(domainoauth.Client{}, domainoauth.ErrClientNotFound)
	h.documents.On("Fetch", mock.Anything, documentURL).Return(clientdocument.Fetched{
		Document: clientdocument.Document{
			ClientID:     documentURL,
			ClientName:   "Cursor",
			RedirectURIs: []string{"https://cursor.example/callback"},
		},
		CacheAge: 10 * time.Minute,
	}, nil)
	h.recordClients()

	client, err := h.service.ClientForID(context.Background(), documentURL)
	require.NoError(t, err)
	require.Equal(t, domainoauth.ClientKindMetadataDocument, client.Kind)
	require.Equal(t, "Cursor", client.Name)
	h.clients.AssertCalled(t, "UpsertClient", mock.Anything, mock.Anything)
}

const (
	challenge    = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
	codeVerifier = "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	codeRaw      = "authorization-code-raw"
	accessRaw    = domainoauth.AccessTokenPrefix + "access"
	refreshRaw   = domainoauth.RefreshTokenPrefix + "refresh"
)

func activeGrant(t *testing.T, scopes ...domainoauth.Scope) domainoauth.Grant {
	t.Helper()

	return domainoauth.Grant{
		ID:        uuid.New(),
		UserID:    uuid.New(),
		ClientID:  domainoauth.ClientIDPrefix + "abc",
		Scopes:    domainoauth.NewScopeSet(scopes...),
		CreatedAt: time.Now().UTC(),
	}
}

func activeRefreshToken(grantID uuid.UUID) domainoauth.RefreshToken {
	return domainoauth.RefreshToken{
		ID:        uuid.New(),
		GrantID:   grantID,
		TokenHash: domainoauth.Hash(refreshRaw),
		CreatedAt: time.Now().UTC(),
		ExpiresAt: time.Now().UTC().Add(time.Hour),
	}
}

func activeAuthorizationCode(client domainoauth.Client) domainoauth.AuthorizationCode {
	now := time.Now().UTC()

	return domainoauth.AuthorizationCode{
		ID:            uuid.New(),
		UserID:        uuid.New(),
		ClientID:      client.ID,
		RedirectURI:   client.RedirectURIs[0],
		CodeChallenge: challenge,
		Scopes:        domainoauth.NewScopeSet(domainoauth.ScopeRead, domainoauth.ScopeWrite),
		ExpiresAt:     now.Add(domainoauth.AuthorizationCodeTTL),
		CreatedAt:     now,
	}
}

func TestExchangeAuthorizationCodeRevokesTheGrantOfACodeUsedTwice(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	client := registeredClient(t, "https://claude.ai/callback")
	code := activeAuthorizationCode(client)

	// A concurrent exchange won the conditional update and recorded its grant.
	usedAt := time.Now().UTC()
	winnerGrantID := uuid.New()
	replayed := code
	replayed.UsedAt = &usedAt
	replayed.GrantID = &winnerGrantID

	h.codes.On("GetAuthorizationCodeByHash", mock.Anything, mock.Anything).Return(code, nil).Once()
	h.codes.On("GetAuthorizationCodeByHash", mock.Anything, mock.Anything).Return(replayed, nil).Once()

	// The mark, grant and pair commit together, so the losing exchange rolls
	// its own grant back and only the winner's grant has to be revoked.
	h.codes.On("RedeemAuthorizationCode", mock.Anything, mock.Anything).
		Return(fmt.Errorf("redeem oauth authorization code: %w", domainoauth.ErrInvalidGrant))
	h.grants.On("RevokeGrant", mock.Anything, mock.Anything, mock.Anything).Return(nil)
	h.grants.On("RevokeGrantTokens", mock.Anything, mock.Anything, mock.Anything).Return(nil)

	_, err := h.service.ExchangeAuthorizationCode(context.Background(), ExchangeAuthorizationCodeInput{
		Code:         codeRaw,
		ClientID:     client.ID,
		RedirectURI:  client.RedirectURIs[0],
		CodeVerifier: codeVerifier,
	})
	require.ErrorIs(t, err, domainoauth.ErrInvalidGrant)
	h.grants.AssertCalled(t, "RevokeGrant", mock.Anything, winnerGrantID, mock.Anything)
	h.grants.AssertCalled(t, "RevokeGrantTokens", mock.Anything, winnerGrantID, mock.Anything)
	h.grants.AssertNumberOfCalls(t, "RevokeGrant", 1)
}

func TestRefreshOfALostRotationRevokesTheGrant(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	grant := activeGrant(t, domainoauth.ScopeRead)
	stored := activeRefreshToken(grant.ID)
	h.tokens.On("GetRefreshTokenByHash", mock.Anything, mock.Anything).Return(stored, nil)
	h.grants.On("GetGrant", mock.Anything, grant.ID).Return(grant, nil)
	h.tokens.On("RotateRefreshToken", mock.Anything, mock.Anything).
		Return(fmt.Errorf("rotate oauth refresh token: %w", domainoauth.ErrInvalidGrant))
	h.grants.On("RevokeGrant", mock.Anything, grant.ID, mock.Anything).Return(nil)
	h.grants.On("RevokeGrantTokens", mock.Anything, grant.ID, mock.Anything).Return(nil)

	_, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: grant.ClientID})
	require.ErrorIs(t, err, domainoauth.ErrInvalidGrant)
	h.grants.AssertCalled(t, "RevokeGrant", mock.Anything, grant.ID, mock.Anything)
	h.grants.AssertCalled(t, "RevokeGrantTokens", mock.Anything, grant.ID, mock.Anything)
}

func TestTokenEndpointsRefuseAForeignResourceBeforeReadingTheSecret(t *testing.T) {
	t.Parallel()

	const foreign = "https://other.example"

	t.Run("authorization code", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		client := registeredClient(t, "https://claude.ai/callback")

		_, err := h.service.ExchangeAuthorizationCode(context.Background(), ExchangeAuthorizationCodeInput{
			Code:         codeRaw,
			ClientID:     client.ID,
			RedirectURI:  client.RedirectURIs[0],
			CodeVerifier: codeVerifier,
			Resource:     foreign,
		})
		require.ErrorIs(t, err, domainoauth.ErrInvalidTarget)
		h.codes.AssertNotCalled(t, "GetAuthorizationCodeByHash", mock.Anything, mock.Anything)
	})

	t.Run("refresh token", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)

		_, err := h.service.Refresh(context.Background(), RefreshInput{
			RefreshToken: refreshRaw,
			ClientID:     domainoauth.ClientIDPrefix + "abc",
			Resource:     foreign,
		})
		require.ErrorIs(t, err, domainoauth.ErrInvalidTarget)
		h.tokens.AssertNotCalled(t, "GetRefreshTokenByHash", mock.Anything, mock.Anything)
	})

	t.Run("device code", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)

		_, err := h.service.ExchangeDeviceCode(context.Background(), ExchangeDeviceCodeInput{
			DeviceCode: "device-code-raw",
			ClientID:   domainoauth.ClientIDPrefix + "abc",
			Resource:   foreign,
		})
		require.ErrorIs(t, err, domainoauth.ErrInvalidTarget)
		h.devices.AssertNotCalled(t, "GetDeviceAuthorizationByDeviceCodeHash", mock.Anything, mock.Anything)
	})
}

func TestRefreshKeepsTheGrantWhenTheRotationFailsForAnotherReason(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	grant := activeGrant(t, domainoauth.ScopeRead)
	stored := activeRefreshToken(grant.ID)
	h.tokens.On("GetRefreshTokenByHash", mock.Anything, mock.Anything).Return(stored, nil)
	h.grants.On("GetGrant", mock.Anything, grant.ID).Return(grant, nil)
	// A connection failure rolled the transaction back: the token is still
	// usable, so the grant must survive.
	h.tokens.On("RotateRefreshToken", mock.Anything, mock.Anything).
		Return(errors.New("connection reset by peer"))

	_, err := h.service.Refresh(context.Background(), RefreshInput{RefreshToken: refreshRaw, ClientID: grant.ClientID})
	require.Error(t, err)
	require.NotErrorIs(t, err, domainoauth.ErrInvalidGrant)
	h.grants.AssertNotCalled(t, "RevokeGrant", mock.Anything, mock.Anything, mock.Anything)
	h.grants.AssertNotCalled(t, "RevokeGrantTokens", mock.Anything, mock.Anything, mock.Anything)
}

func TestRevokeReportsAStoreFailureSoTheClientCanRetry(t *testing.T) {
	t.Parallel()

	t.Run("lookup failure", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		h.tokens.On("GetAccessTokenByHash", mock.Anything, mock.Anything).
			Return(domainoauth.AccessToken{}, errors.New("connection reset by peer"))

		err := h.service.Revoke(context.Background(), accessRaw)
		require.Error(t, err)
		require.NotErrorIs(t, err, domainoauth.ErrInvalidToken)
	})

	t.Run("revoke failure", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		grant := activeGrant(t, domainoauth.ScopeRead)
		h.tokens.On("GetAccessTokenByHash", mock.Anything, mock.Anything).
			Return(domainoauth.AccessToken{ID: uuid.New(), GrantID: grant.ID}, nil)
		h.grants.On("RevokeGrant", mock.Anything, grant.ID, mock.Anything).
			Return(errors.New("connection reset by peer"))

		require.Error(t, h.service.Revoke(context.Background(), accessRaw))
	})
}

func TestTokenGrantsReportAConsumptionFailureAsAServerFailure(t *testing.T) {
	t.Parallel()

	// The transaction rolled back, so the secret is still redeemable: the client
	// must retry the same exchange, not start over.
	t.Run("authorization code", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		client := registeredClient(t, "https://claude.ai/callback")
		h.codes.On("GetAuthorizationCodeByHash", mock.Anything, mock.Anything).
			Return(activeAuthorizationCode(client), nil)
		h.codes.On("RedeemAuthorizationCode", mock.Anything, mock.Anything).
			Return(errors.New("connection reset by peer"))

		_, err := h.service.ExchangeAuthorizationCode(context.Background(), ExchangeAuthorizationCodeInput{
			Code:         codeRaw,
			ClientID:     client.ID,
			RedirectURI:  client.RedirectURIs[0],
			CodeVerifier: codeVerifier,
		})
		require.Error(t, err)
		require.NotErrorIs(t, err, domainoauth.ErrInvalidGrant)
		h.grants.AssertNotCalled(t, "RevokeGrant", mock.Anything, mock.Anything, mock.Anything)
		h.codes.AssertNumberOfCalls(t, "GetAuthorizationCodeByHash", 1)
	})

	t.Run("device code", func(t *testing.T) {
		t.Parallel()

		h := newHarness(t)
		client := registeredClient(t, "https://claude.ai/callback")
		now := time.Now().UTC()
		approver := uuid.New()
		approvedAt := now
		h.devices.On("GetDeviceAuthorizationByDeviceCodeHash", mock.Anything, mock.Anything).
			Return(domainoauth.DeviceAuthorization{
				ID:         uuid.New(),
				ClientID:   client.ID,
				UserCode:   "ABCD-EFGH",
				Scopes:     domainoauth.NewScopeSet(domainoauth.ScopeRead),
				ExpiresAt:  now.Add(time.Hour),
				CreatedAt:  now,
				UserID:     &approver,
				ApprovedAt: &approvedAt,
			}, nil)
		h.devices.On("ConsumeDeviceAuthorization", mock.Anything, mock.Anything).
			Return(errors.New("connection reset by peer"))

		_, err := h.service.ExchangeDeviceCode(context.Background(), ExchangeDeviceCodeInput{
			DeviceCode: "device-code-raw",
			ClientID:   client.ID,
		})
		require.Error(t, err)
		require.NotErrorIs(t, err, domainoauth.ErrInvalidGrant)
		h.grants.AssertNotCalled(t, "RevokeGrant", mock.Anything, mock.Anything, mock.Anything)
	})
}
