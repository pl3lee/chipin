// Package oauth is the ChipIn authorization server: client registration, the
// consent and device approvals, and the tokens a grant issues.
package oauth

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
)

const (
	// maxClientNameLength and maxClientURILength are what a registration may
	// carry, matching the column constraints.
	maxClientNameLength = 100
	maxClientURILength  = 2048
)

// supportedGrantTypes are the grants a dynamic registration may name.
var supportedGrantTypes = map[string]struct{}{
	domainoauth.GrantTypeAuthorizationCode: {},
	domainoauth.GrantTypeRefreshToken:      {},
	domainoauth.GrantTypeDeviceCode:        {},
}

type OAuthServiceImpl struct {
	clients   ClientRepository
	grants    GrantRepository
	tokens    TokenRepository
	requests  AuthorizationRequestRepository
	codes     AuthorizationCodeRepository
	devices   DeviceRepository
	documents DocumentGateway

	publicOrigin    string
	accessTokenTTL  time.Duration
	refreshTokenTTL time.Duration
	now             func() time.Time
}

func NewOAuthService(
	clients ClientRepository,
	grants GrantRepository,
	tokens TokenRepository,
	requests AuthorizationRequestRepository,
	codes AuthorizationCodeRepository,
	devices DeviceRepository,
	documents DocumentGateway,
	publicOrigin string,
	accessTokenTTL time.Duration,
	refreshTokenTTL time.Duration,
) *OAuthServiceImpl {
	return &OAuthServiceImpl{
		clients:         clients,
		grants:          grants,
		tokens:          tokens,
		requests:        requests,
		codes:           codes,
		devices:         devices,
		documents:       documents,
		publicOrigin:    strings.TrimRight(strings.TrimSpace(publicOrigin), "/"),
		accessTokenTTL:  accessTokenTTL,
		refreshTokenTTL: refreshTokenTTL,
		now:             func() time.Time { return time.Now().UTC() },
	}
}

type RegisterClientInput struct {
	Name                    string
	RedirectURIs            []string
	GrantTypes              []string
	TokenEndpointAuthMethod string
	ClientURI               string
	LogoURI                 string
	SoftwareID              string
	SoftwareVersion         string
}

type RegisterClientOutput struct {
	Client domainoauth.Client
}

// RegisterClient implements RFC 7591 dynamic client registration. Every ChipIn
// client is public: a secret-based auth method is refused.
func (s *OAuthServiceImpl) RegisterClient(ctx context.Context, input RegisterClientInput) (RegisterClientOutput, error) {
	name := strings.TrimSpace(input.Name)
	if name == "" || len(name) > maxClientNameLength {
		return RegisterClientOutput{}, fmt.Errorf("validate client_name: %w", domainoauth.ErrInvalidClientMetadata)
	}
	if method := strings.TrimSpace(input.TokenEndpointAuthMethod); method != "" && method != "none" {
		return RegisterClientOutput{}, fmt.Errorf("validate token_endpoint_auth_method: %w", domainoauth.ErrInvalidClientMetadata)
	}

	clientURI, err := optionalURL(input.ClientURI)
	if err != nil {
		return RegisterClientOutput{}, fmt.Errorf("validate client_uri: %w", domainoauth.ErrInvalidClientMetadata)
	}
	logoURI, err := optionalURL(input.LogoURI)
	if err != nil {
		return RegisterClientOutput{}, fmt.Errorf("validate logo_uri: %w", domainoauth.ErrInvalidClientMetadata)
	}

	grantTypes, err := normalizeGrantTypes(input.GrantTypes)
	if err != nil {
		return RegisterClientOutput{}, err
	}

	redirectURIs := make([]string, 0, len(input.RedirectURIs))
	for _, redirectURI := range input.RedirectURIs {
		trimmed := strings.TrimSpace(redirectURI)
		if err := domainoauth.ValidateRedirectURI(trimmed); err != nil {
			return RegisterClientOutput{}, err
		}
		redirectURIs = append(redirectURIs, trimmed)
	}
	if len(redirectURIs) > domainoauth.MaxRedirectURIs {
		return RegisterClientOutput{}, fmt.Errorf("at most %d redirect uris: %w", domainoauth.MaxRedirectURIs, domainoauth.ErrInvalidRedirectURI)
	}
	if len(redirectURIs) == 0 && containsGrantType(grantTypes, domainoauth.GrantTypeAuthorizationCode) {
		return RegisterClientOutput{}, fmt.Errorf("authorization_code needs a redirect uri: %w", domainoauth.ErrInvalidRedirectURI)
	}

	clientID, err := domainoauth.NewClientID()
	if err != nil {
		return RegisterClientOutput{}, err
	}

	client, err := s.clients.UpsertClient(ctx, domainoauth.Client{
		ID:              clientID,
		Kind:            domainoauth.ClientKindRegistered,
		Name:            moderation.Mask(ctx, moderation.AgentName, name),
		URI:             clientURI,
		LogoURI:         logoURI,
		RedirectURIs:    redirectURIs,
		GrantTypes:      grantTypes,
		SoftwareID:      optionalString(input.SoftwareID),
		SoftwareVersion: optionalString(input.SoftwareVersion),
		IssuedAt:        s.now(),
	})
	if err != nil {
		return RegisterClientOutput{}, fmt.Errorf("register oauth client: %w", err)
	}

	return RegisterClientOutput{Client: client}, nil
}

// ClientForID resolves a client id: a registered client comes from the store, a
// metadata document client from its cache or, when the cache lapsed, the host
// the id names.
func (s *OAuthServiceImpl) ClientForID(ctx context.Context, clientID string) (domainoauth.Client, error) {
	trimmed := strings.TrimSpace(clientID)
	if trimmed == "" {
		return domainoauth.Client{}, fmt.Errorf("client id: %w", domainoauth.ErrInvalidClientID)
	}

	stored, err := s.clients.GetClient(ctx, trimmed)
	now := s.now()
	switch {
	case err == nil && stored.Kind == domainoauth.ClientKindRegistered:
		return stored, nil
	case err == nil && stored.MetadataExpiresAt != nil && now.Before(*stored.MetadataExpiresAt):
		return stored, nil
	case err != nil && !errors.Is(err, domainoauth.ErrClientNotFound):
		return domainoauth.Client{}, err
	}

	if strings.HasPrefix(trimmed, domainoauth.ClientIDPrefix) {
		return domainoauth.Client{}, fmt.Errorf("client %q: %w", trimmed, domainoauth.ErrClientNotFound)
	}

	fetched, fetchErr := s.documents.Fetch(ctx, trimmed)
	if fetchErr != nil {
		return domainoauth.Client{}, fmt.Errorf("client %q: %w", trimmed, domainoauth.ErrClientNotFound)
	}

	expiresAt := now.Add(fetched.CacheAge)
	document := fetched.Document
	client, upsertErr := s.clients.UpsertClient(ctx, domainoauth.Client{
		ID:                trimmed,
		Kind:              domainoauth.ClientKindMetadataDocument,
		Name:              moderation.Mask(ctx, moderation.AgentName, strings.TrimSpace(document.ClientName)),
		URI:               optionalString(document.ClientURI),
		LogoURI:           optionalString(document.LogoURI),
		RedirectURIs:      document.RedirectURIs,
		GrantTypes:        []string{domainoauth.GrantTypeAuthorizationCode, domainoauth.GrantTypeRefreshToken},
		SoftwareID:        optionalString(document.SoftwareID),
		SoftwareVersion:   optionalString(document.SoftwareVersion),
		IssuedAt:          now,
		MetadataExpiresAt: &expiresAt,
	})
	if upsertErr != nil {
		return domainoauth.Client{}, fmt.Errorf("cache client metadata document: %w", upsertErr)
	}

	return client, nil
}

type StartAuthorizationInput struct {
	ResponseType        string
	ClientID            string
	RedirectURI         string
	CodeChallenge       string
	CodeChallengeMethod string
	Scope               string
	State               string
	Resource            string
}

// StartAuthorizationOutput carries what the browser needs when the request is
// refused: RedirectURI is set only once the client and its redirect URI were
// accepted, so the handler never sends a browser to an unverified address.
type StartAuthorizationOutput struct {
	Request     domainoauth.AuthorizationRequest
	RedirectURI string
	State       string
}

func (s *OAuthServiceImpl) StartAuthorization(ctx context.Context, input StartAuthorizationInput) (StartAuthorizationOutput, error) {
	out := StartAuthorizationOutput{State: input.State}

	client, err := s.ClientForID(ctx, input.ClientID)
	if err != nil {
		return out, err
	}
	if input.RedirectURI == "" || !domainoauth.RedirectURIMatches(client.RedirectURIs, input.RedirectURI) {
		return out, fmt.Errorf("redirect uri %q: %w", input.RedirectURI, domainoauth.ErrRedirectURIMismatch)
	}
	out.RedirectURI = input.RedirectURI

	if responseType := strings.TrimSpace(input.ResponseType); responseType != "code" {
		return out, fmt.Errorf("response_type %q: %w", responseType, domainoauth.ErrUnsupportedResponseType)
	}
	if !client.AllowsGrantType(domainoauth.GrantTypeAuthorizationCode) {
		return out, fmt.Errorf("client %q: %w", client.ID, domainoauth.ErrUnsupportedGrantType)
	}
	if method := strings.TrimSpace(input.CodeChallengeMethod); method != "" && method != "S256" {
		return out, fmt.Errorf("code_challenge_method %q: %w", method, domainoauth.ErrInvalidCodeChallenge)
	}
	if err := domainoauth.ValidateCodeChallenge(strings.TrimSpace(input.CodeChallenge)); err != nil {
		return out, err
	}
	scopes, err := domainoauth.ParseScopes(input.Scope)
	if err != nil {
		return out, err
	}
	if err := s.validateResource(input.Resource); err != nil {
		return out, err
	}

	now := s.now()
	request, createErr := s.requests.CreateAuthorizationRequest(ctx, domainoauth.AuthorizationRequest{
		ID:            newID(),
		ClientID:      client.ID,
		RedirectURI:   input.RedirectURI,
		CodeChallenge: strings.TrimSpace(input.CodeChallenge),
		Scopes:        scopes,
		State:         input.State,
		Resource:      strings.TrimSpace(input.Resource),
		ExpiresAt:     now.Add(domainoauth.AuthorizationRequestTTL),
		CreatedAt:     now,
	})
	if createErr != nil {
		return out, fmt.Errorf("start authorization: %w", createErr)
	}

	out.Request = request

	return out, nil
}

type AuthorizationRequestView struct {
	Request domainoauth.AuthorizationRequest
	Client  domainoauth.Client
}

// GetAuthorizationRequest loads a pending request for the consent page. A used
// or expired request is not found, so a reloaded page cannot approve twice.
func (s *OAuthServiceImpl) GetAuthorizationRequest(ctx context.Context, requestID uuid.UUID) (AuthorizationRequestView, error) {
	request, err := s.requests.GetAuthorizationRequest(ctx, requestID)
	if err != nil {
		return AuthorizationRequestView{}, err
	}
	if !request.IsPending(s.now()) {
		return AuthorizationRequestView{}, fmt.Errorf("authorization request %s: %w", requestID, domainoauth.ErrAuthorizationRequestNotFound)
	}

	client, err := s.clients.GetClient(ctx, request.ClientID)
	if err != nil {
		return AuthorizationRequestView{}, err
	}

	return AuthorizationRequestView{Request: request, Client: client}, nil
}

type DecideAuthorizationInput struct {
	RequestID uuid.UUID
	UserID    uuid.UUID
	Approve   bool
}

type DecideAuthorizationOutput struct {
	RedirectTo string
}

// DecideAuthorization turns the person's answer into the redirect the consent
// page follows: a code on approval, access_denied on refusal.
func (s *OAuthServiceImpl) DecideAuthorization(ctx context.Context, input DecideAuthorizationInput) (DecideAuthorizationOutput, error) {
	request, err := s.GetAuthorizationRequest(ctx, input.RequestID)
	if err != nil {
		return DecideAuthorizationOutput{}, err
	}

	now := s.now()
	decision := domainoauth.DecideAuthorizationRequestInput{RequestID: request.Request.ID, UsedAt: now}
	var codeRaw string
	if input.Approve {
		secret, err := domainoauth.NewAuthorizationCode()
		if err != nil {
			return DecideAuthorizationOutput{}, err
		}
		codeRaw = secret.Raw
		decision.Code = &domainoauth.AuthorizationCode{
			ID:            newID(),
			RequestID:     request.Request.ID,
			UserID:        input.UserID,
			ClientID:      request.Request.ClientID,
			RedirectURI:   request.Request.RedirectURI,
			CodeChallenge: request.Request.CodeChallenge,
			Scopes:        request.Request.Scopes,
			Resource:      request.Request.Resource,
			CodeHash:      secret.Hash,
			ExpiresAt:     now.Add(domainoauth.AuthorizationCodeTTL),
			CreatedAt:     now,
		}
	}

	// The consumption and the code commit together, so a failed insert leaves
	// the request pending and the person can decide again.
	if err := s.requests.DecideAuthorizationRequest(ctx, decision); err != nil {
		if errors.Is(err, domainoauth.ErrAuthorizationRequestUsed) {
			return DecideAuthorizationOutput{}, fmt.Errorf("decide authorization request: %w", domainoauth.ErrAuthorizationRequestNotFound)
		}

		return DecideAuthorizationOutput{}, err
	}

	if !input.Approve {
		return DecideAuthorizationOutput{
			RedirectTo: authorizationErrorRedirect(request.Request.RedirectURI, "access_denied", request.Request.State),
		}, nil
	}

	return DecideAuthorizationOutput{
		RedirectTo: authorizationCodeRedirect(request.Request.RedirectURI, codeRaw, request.Request.State),
	}, nil
}

type ExchangeAuthorizationCodeInput struct {
	Code         string
	ClientID     string
	RedirectURI  string
	CodeVerifier string
	Resource     string
}

// ExchangeAuthorizationCode redeems an approval for a token pair. A code that
// comes back a second time revokes the grant it produced.
func (s *OAuthServiceImpl) ExchangeAuthorizationCode(ctx context.Context, input ExchangeAuthorizationCodeInput) (TokenOutput, error) {
	// A target the request names is refused before the code is looked at, so a
	// refused request cannot consume it.
	if err := s.validateResource(input.Resource); err != nil {
		return TokenOutput{}, err
	}

	code, err := s.codes.GetAuthorizationCodeByHash(ctx, domainoauth.Hash(strings.TrimSpace(input.Code)))
	if err != nil {
		return TokenOutput{}, err
	}

	now := s.now()
	if !code.IsActive(now) {
		if code.UsedAt != nil && code.GrantID != nil {
			_ = s.revokeGrant(ctx, *code.GrantID)
		}

		return TokenOutput{}, fmt.Errorf("exchange authorization code: %w", domainoauth.ErrInvalidGrant)
	}
	if code.ClientID != strings.TrimSpace(input.ClientID) {
		return TokenOutput{}, fmt.Errorf("exchange authorization code for another client: %w", domainoauth.ErrInvalidGrant)
	}
	if code.RedirectURI != input.RedirectURI {
		return TokenOutput{}, fmt.Errorf("exchange authorization code for another redirect uri: %w", domainoauth.ErrInvalidGrant)
	}
	if !domainoauth.VerifyPKCE(input.CodeVerifier, code.CodeChallenge) {
		return TokenOutput{}, fmt.Errorf("verify code verifier: %w", domainoauth.ErrInvalidGrant)
	}

	grant := newGrant(code.UserID, code.ClientID, code.Scopes, now)
	tokens, err := s.mintTokens(grant.ID, now)
	if err != nil {
		return TokenOutput{}, err
	}
	// The mark, the grant and the pair commit together, so a lost race leaves
	// no grant of its own behind. The winner's grant is still recorded on the
	// code, so a replay reloads the code and revokes that one too.
	if redeemErr := s.codes.RedeemAuthorizationCode(ctx, domainoauth.RedeemAuthorizationCodeInput{
		CodeID: code.ID,
		UsedAt: now,
		Grant:  grant,
		Issue:  domainoauth.TokenIssue{Access: tokens.access, Refresh: tokens.refresh},
	}); redeemErr != nil {
		if !errors.Is(redeemErr, domainoauth.ErrInvalidGrant) {
			// The transaction rolled back, so the code is still redeemable:
			// this is a server failure, not a reason for the client to restart.
			return TokenOutput{}, fmt.Errorf("redeem authorization code: %w", redeemErr)
		}
		// Only a lost conditional update is a replay. The code records the
		// winner's grant, so reload it and revoke that one.
		if stored, reloadErr := s.codes.GetAuthorizationCodeByHash(ctx, domainoauth.Hash(strings.TrimSpace(input.Code))); reloadErr == nil && stored.GrantID != nil {
			_ = s.revokeGrant(ctx, *stored.GrantID)
		}

		return TokenOutput{}, fmt.Errorf("redeem authorization code: %w", domainoauth.ErrInvalidGrant)
	}

	return s.tokenOutput(tokens, grant.Scopes), nil
}

type RefreshInput struct {
	RefreshToken string
	ClientID     string
	Scope        string
	Resource     string
}

// Refresh rotates a refresh token. Presenting one that was already rotated is
// treated as a leaked token: the whole grant is revoked.
func (s *OAuthServiceImpl) Refresh(ctx context.Context, input RefreshInput) (TokenOutput, error) {
	if err := s.validateResource(input.Resource); err != nil {
		return TokenOutput{}, err
	}

	stored, err := s.tokens.GetRefreshTokenByHash(ctx, domainoauth.Hash(strings.TrimSpace(input.RefreshToken)))
	if err != nil {
		return TokenOutput{}, err
	}

	now := s.now()
	if stored.WasRotated() || stored.RevokedAt != nil {
		_ = s.revokeGrant(ctx, stored.GrantID)

		return TokenOutput{}, fmt.Errorf("refresh a rotated token: %w", domainoauth.ErrInvalidGrant)
	}
	if !stored.IsActive(now) {
		return TokenOutput{}, fmt.Errorf("refresh an expired token: %w", domainoauth.ErrInvalidGrant)
	}

	grant, err := s.grants.GetGrant(ctx, stored.GrantID)
	if err != nil {
		return TokenOutput{}, err
	}
	if grant.ClientID != strings.TrimSpace(input.ClientID) || !grant.IsActive() {
		return TokenOutput{}, fmt.Errorf("refresh a token of another grant: %w", domainoauth.ErrInvalidGrant)
	}

	var narrowed *domainoauth.ScopeSet
	if rawScope := strings.TrimSpace(input.Scope); rawScope != "" {
		scopes, scopeErr := domainoauth.ParseScopes(rawScope)
		if scopeErr != nil {
			return TokenOutput{}, scopeErr
		}
		if !scopes.IsSubsetOf(grant.Scopes) {
			return TokenOutput{}, fmt.Errorf("widen scope on refresh: %w", domainoauth.ErrInvalidScope)
		}
		if scopes != grant.Scopes {
			narrowed = &scopes
			grant.Scopes = scopes
		}
	}

	tokens, err := s.mintTokens(grant.ID, now)
	if err != nil {
		return TokenOutput{}, err
	}
	// The rotation, the narrowed scope and the new pair commit together: a
	// failed insert leaves the grant's scope and the presented token as they
	// were, instead of stranding the client with neither a pair nor its scope.
	if rotateErr := s.tokens.RotateRefreshToken(ctx, domainoauth.RotateRefreshTokenInput{
		Current: domainoauth.RefreshToken{ID: stored.ID, RotatedAt: &now},
		Issue:   domainoauth.TokenIssue{Access: tokens.access, Refresh: tokens.refresh},
		Scopes:  narrowed,
	}); rotateErr != nil {
		// Only a lost conditional update means the token came back twice, and a
		// token presented twice is a leak: revoke the grant, which also ends the
		// winner's pair. Any other failure rolled the transaction back and left
		// the presented token usable, so it must not end the grant.
		if errors.Is(rotateErr, domainoauth.ErrInvalidGrant) {
			_ = s.revokeGrant(ctx, stored.GrantID)
		}

		return TokenOutput{}, fmt.Errorf("rotate refresh token: %w", rotateErr)
	}

	return s.tokenOutput(tokens, grant.Scopes), nil
}

// Revoke ends the grant a token belongs to. RFC 7009 makes it idempotent, so an
// unknown or already dead token is not an error.
func (s *OAuthServiceImpl) Revoke(ctx context.Context, tokenValue string) error {
	raw := strings.TrimSpace(tokenValue)
	if raw == "" {
		return nil
	}

	var grantID uuid.UUID
	switch {
	case domainoauth.IsAccessToken(raw):
		stored, err := s.tokens.GetAccessTokenByHash(ctx, domainoauth.Hash(raw))
		if err != nil {
			// An unknown token is nothing to revoke; any other lookup failure
			// must reach the client so it can retry.
			if errors.Is(err, domainoauth.ErrInvalidToken) {
				return nil
			}

			return fmt.Errorf("revoke access token: %w", err)
		}
		grantID = stored.GrantID
	case domainoauth.IsRefreshToken(raw):
		stored, err := s.tokens.GetRefreshTokenByHash(ctx, domainoauth.Hash(raw))
		if err != nil {
			if errors.Is(err, domainoauth.ErrInvalidGrant) {
				return nil
			}

			return fmt.Errorf("revoke refresh token: %w", err)
		}
		grantID = stored.GrantID
	default:
		return nil
	}

	return s.revokeGrant(ctx, grantID)
}

type StartDeviceAuthorizationInput struct {
	ClientID string
	Scope    string
	Resource string
}

type StartDeviceAuthorizationOutput struct {
	DeviceCode              string
	UserCode                string
	VerificationURI         string
	VerificationURIComplete string
	ExpiresIn               int
	Interval                int
}

// StartDeviceAuthorization begins an RFC 8628 device grant.
func (s *OAuthServiceImpl) StartDeviceAuthorization(ctx context.Context, input StartDeviceAuthorizationInput) (StartDeviceAuthorizationOutput, error) {
	client, err := s.ClientForID(ctx, input.ClientID)
	if err != nil {
		return StartDeviceAuthorizationOutput{}, err
	}
	if !client.AllowsGrantType(domainoauth.GrantTypeDeviceCode) {
		return StartDeviceAuthorizationOutput{}, fmt.Errorf("client %q: %w", client.ID, domainoauth.ErrUnsupportedGrantType)
	}
	scopes, err := domainoauth.ParseScopes(input.Scope)
	if err != nil {
		return StartDeviceAuthorizationOutput{}, err
	}
	if err := s.validateResource(input.Resource); err != nil {
		return StartDeviceAuthorizationOutput{}, err
	}

	deviceSecret, err := domainoauth.NewDeviceCode()
	if err != nil {
		return StartDeviceAuthorizationOutput{}, err
	}
	userCode, err := domainoauth.NewUserCode()
	if err != nil {
		return StartDeviceAuthorizationOutput{}, err
	}

	now := s.now()
	device, err := s.devices.CreateDeviceAuthorization(ctx, domainoauth.DeviceAuthorization{
		ID:             newID(),
		ClientID:       client.ID,
		DeviceCodeHash: deviceSecret.Hash,
		UserCode:       domainoauth.NormalizeUserCode(userCode),
		Scopes:         scopes,
		Resource:       strings.TrimSpace(input.Resource),
		Interval:       domainoauth.DevicePollInterval,
		ExpiresAt:      now.Add(domainoauth.DeviceCodeTTL),
		CreatedAt:      now,
	})
	if err != nil {
		return StartDeviceAuthorizationOutput{}, fmt.Errorf("start device authorization: %w", err)
	}

	verificationURI := s.publicOrigin + "/device"

	return StartDeviceAuthorizationOutput{
		DeviceCode:              deviceSecret.Raw,
		UserCode:                userCode,
		VerificationURI:         verificationURI,
		VerificationURIComplete: verificationURI + "?" + url.Values{"user_code": {userCode}}.Encode(),
		ExpiresIn:               int(domainoauth.DeviceCodeTTL.Seconds()),
		Interval:                int(device.Interval.Seconds()),
	}, nil
}

type DeviceRequestView struct {
	Device domainoauth.DeviceAuthorization
	Client domainoauth.Client
}

// GetDeviceRequest loads a pending device request by the code the person typed.
func (s *OAuthServiceImpl) GetDeviceRequest(ctx context.Context, userCode string) (DeviceRequestView, error) {
	device, err := s.pendingDevice(ctx, userCode)
	if err != nil {
		return DeviceRequestView{}, err
	}

	client, err := s.clients.GetClient(ctx, device.ClientID)
	if err != nil {
		return DeviceRequestView{}, err
	}

	return DeviceRequestView{Device: device, Client: client}, nil
}

type DecideDeviceInput struct {
	UserCode string
	UserID   uuid.UUID
	Approve  bool
}

// DecideDevice records the person's answer to a device request.
func (s *OAuthServiceImpl) DecideDevice(ctx context.Context, input DecideDeviceInput) error {
	device, err := s.pendingDevice(ctx, input.UserCode)
	if err != nil {
		return err
	}

	now := s.now()
	userID := input.UserID
	if input.Approve {
		_, err = s.devices.ApproveDeviceAuthorization(ctx, domainoauth.DeviceAuthorization{
			ID:         device.ID,
			UserID:     &userID,
			ApprovedAt: &now,
		})
	} else {
		_, err = s.devices.DenyDeviceAuthorization(ctx, domainoauth.DeviceAuthorization{
			ID:       device.ID,
			UserID:   &userID,
			DeniedAt: &now,
		})
	}
	if err != nil {
		if errors.Is(err, domainoauth.ErrDeviceRequestNotFound) {
			return fmt.Errorf("decide device authorization: %w", domainoauth.ErrDeviceRequestNotFound)
		}

		return fmt.Errorf("decide device authorization: %w", err)
	}

	return nil
}

type ExchangeDeviceCodeInput struct {
	DeviceCode string
	ClientID   string
	Resource   string
}

// ExchangeDeviceCode answers a poll: pending, slow down, refused, expired or a
// fresh token pair.
func (s *OAuthServiceImpl) ExchangeDeviceCode(ctx context.Context, input ExchangeDeviceCodeInput) (TokenOutput, error) {
	if err := s.validateResource(input.Resource); err != nil {
		return TokenOutput{}, err
	}

	device, err := s.devices.GetDeviceAuthorizationByDeviceCodeHash(ctx, domainoauth.Hash(strings.TrimSpace(input.DeviceCode)))
	if err != nil {
		return TokenOutput{}, err
	}
	if device.ClientID != strings.TrimSpace(input.ClientID) {
		return TokenOutput{}, fmt.Errorf("poll a device code of another client: %w", domainoauth.ErrInvalidGrant)
	}

	now := s.now()
	switch {
	case device.ConsumedAt != nil:
		return TokenOutput{}, fmt.Errorf("poll a consumed device code: %w", domainoauth.ErrInvalidGrant)
	case device.IsDenied():
		return TokenOutput{}, fmt.Errorf("poll a denied device code: %w", domainoauth.ErrAccessDenied)
	case device.IsExpired(now):
		return TokenOutput{}, fmt.Errorf("poll an expired device code: %w", domainoauth.ErrExpiredToken)
	}

	if !device.IsApproved() {
		return TokenOutput{}, s.recordPoll(ctx, device, now)
	}

	if device.UserID == nil {
		return TokenOutput{}, fmt.Errorf("poll an approved device code without an approver: %w", domainoauth.ErrInvalidGrant)
	}
	grant := newGrant(*device.UserID, device.ClientID, device.Scopes, now)
	tokens, err := s.mintTokens(grant.ID, now)
	if err != nil {
		return TokenOutput{}, err
	}
	// The consume, the grant and the pair commit together, so a device code
	// that loses the conditional update issues nothing.
	if consumeErr := s.devices.ConsumeDeviceAuthorization(ctx, domainoauth.ConsumeDeviceAuthorizationInput{
		DeviceID:   device.ID,
		ConsumedAt: now,
		Grant:      grant,
		Issue:      domainoauth.TokenIssue{Access: tokens.access, Refresh: tokens.refresh},
	}); consumeErr != nil {
		if !errors.Is(consumeErr, domainoauth.ErrInvalidGrant) {
			// The transaction rolled back, so the device code is still
			// redeemable: this is a server failure, not a lost poll.
			return TokenOutput{}, fmt.Errorf("consume device authorization: %w", consumeErr)
		}

		return TokenOutput{}, fmt.Errorf("consume device authorization: %w", domainoauth.ErrInvalidGrant)
	}

	return s.tokenOutput(tokens, grant.Scopes), nil
}

// recordPoll answers a poll of a request the person has not decided yet, and
// grows the interval of a client that polls faster than it was told to.
func (s *OAuthServiceImpl) recordPoll(ctx context.Context, device domainoauth.DeviceAuthorization, now time.Time) error {
	interval := device.Interval
	response := domainoauth.ErrAuthorizationPending
	if device.PolledTooSoon(now) {
		interval += domainoauth.SlowDownStep
		response = domainoauth.ErrSlowDown
	}

	lastPolledAt := now
	if _, err := s.devices.TouchDevicePoll(ctx, domainoauth.DeviceAuthorization{
		ID:           device.ID,
		LastPolledAt: &lastPolledAt,
		Interval:     interval,
	}); err != nil {
		return fmt.Errorf("record device poll: %w", err)
	}

	return fmt.Errorf("poll device authorization: %w", response)
}

type Connection struct {
	Grant  domainoauth.Grant
	Client domainoauth.Client
}

// ListConnections is the person's connected agents, newest first.
func (s *OAuthServiceImpl) ListConnections(ctx context.Context, userID uuid.UUID) ([]Connection, error) {
	grants, err := s.grants.ListGrantsByUser(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("list connections: %w", err)
	}

	clients := make(map[string]domainoauth.Client, len(grants))
	connections := make([]Connection, 0, len(grants))
	for _, grant := range grants {
		client, found := clients[grant.ClientID]
		if !found {
			client, err = s.clients.GetClient(ctx, grant.ClientID)
			if err != nil {
				return nil, fmt.Errorf("read connection client: %w", err)
			}
			clients[grant.ClientID] = client
		}
		connections = append(connections, Connection{Grant: grant, Client: client})
	}

	return connections, nil
}

// Disconnect ends one of the person's own grants.
func (s *OAuthServiceImpl) Disconnect(ctx context.Context, userID uuid.UUID, grantID uuid.UUID) error {
	now := s.now()
	grant, err := s.grants.RevokeGrantForUser(ctx, domainoauth.Grant{ID: grantID, UserID: userID, RevokedAt: &now})
	if err != nil {
		return fmt.Errorf("disconnect agent: %w", err)
	}

	return s.grants.RevokeGrantTokens(ctx, grant.ID, now)
}

type TokenOutput struct {
	AccessToken  string
	RefreshToken string
	Scopes       domainoauth.ScopeSet
	ExpiresIn    int
}

// newGrant is the grant a fresh approval creates, before the store records it.
func newGrant(userID uuid.UUID, clientID string, scopes domainoauth.ScopeSet, now time.Time) domainoauth.Grant {
	return domainoauth.Grant{
		ID:        newID(),
		UserID:    userID,
		ClientID:  clientID,
		Scopes:    scopes,
		CreatedAt: now,
	}
}

// issuedTokens is a freshly minted pair: the rows the store keeps and the
// secrets the client receives once those rows commit.
type issuedTokens struct {
	access     domainoauth.AccessToken
	refresh    domainoauth.RefreshToken
	accessRaw  string
	refreshRaw string
}

func (s *OAuthServiceImpl) mintTokens(grantID uuid.UUID, now time.Time) (issuedTokens, error) {
	access, err := domainoauth.NewAccessToken()
	if err != nil {
		return issuedTokens{}, err
	}
	refresh, err := domainoauth.NewRefreshToken()
	if err != nil {
		return issuedTokens{}, err
	}

	return issuedTokens{
		access: domainoauth.AccessToken{
			ID:        newID(),
			GrantID:   grantID,
			TokenHash: access.Hash,
			CreatedAt: now,
			ExpiresAt: now.Add(s.accessTokenTTL),
		},
		refresh: domainoauth.RefreshToken{
			ID:        newID(),
			GrantID:   grantID,
			TokenHash: refresh.Hash,
			CreatedAt: now,
			ExpiresAt: now.Add(s.refreshTokenTTL),
		},
		accessRaw:  access.Raw,
		refreshRaw: refresh.Raw,
	}, nil
}

func (s *OAuthServiceImpl) tokenOutput(tokens issuedTokens, scopes domainoauth.ScopeSet) TokenOutput {
	return TokenOutput{
		AccessToken:  tokens.accessRaw,
		RefreshToken: tokens.refreshRaw,
		Scopes:       scopes,
		ExpiresIn:    int(s.accessTokenTTL.Seconds()),
	}
}

// revokeGrant ends a grant and its tokens. A failure keeps the original error
// the caller reports; the grant is already unusable on a revoked-grant read.
func (s *OAuthServiceImpl) revokeGrant(ctx context.Context, grantID uuid.UUID) error {
	now := s.now()
	if err := s.grants.RevokeGrant(ctx, grantID, now); err != nil {
		return fmt.Errorf("revoke oauth grant: %w", err)
	}
	if err := s.grants.RevokeGrantTokens(ctx, grantID, now); err != nil {
		return fmt.Errorf("revoke oauth grant tokens: %w", err)
	}

	return nil
}

// pendingDevice finds a device request the person can still decide.
func (s *OAuthServiceImpl) pendingDevice(ctx context.Context, userCode string) (domainoauth.DeviceAuthorization, error) {
	if !domainoauth.IsValidUserCode(userCode) {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("user code: %w", domainoauth.ErrDeviceRequestNotFound)
	}

	device, err := s.devices.GetDeviceAuthorizationByUserCode(ctx, domainoauth.NormalizeUserCode(userCode))
	if err != nil {
		return domainoauth.DeviceAuthorization{}, err
	}
	if !device.IsPending(s.now()) {
		return domainoauth.DeviceAuthorization{}, fmt.Errorf("device authorization %s: %w", device.ID, domainoauth.ErrDeviceRequestNotFound)
	}

	return device, nil
}

// validateResource enforces RFC 8707: a token is for this server, and the only
// resource this server offers besides REST is /mcp.
func (s *OAuthServiceImpl) validateResource(resource string) error {
	trimmed := strings.TrimSpace(resource)
	if trimmed == "" {
		return nil
	}
	if s.publicOrigin == "" {
		return fmt.Errorf("resource %q: %w", trimmed, domainoauth.ErrInvalidTarget)
	}

	switch trimmed {
	case s.publicOrigin, s.publicOrigin + "/", s.publicOrigin + "/mcp":
		return nil
	default:
		return fmt.Errorf("resource %q: %w", trimmed, domainoauth.ErrInvalidTarget)
	}
}

func normalizeGrantTypes(requested []string) ([]string, error) {
	if len(requested) == 0 {
		return domainoauth.DefaultGrantTypes, nil
	}

	grantTypes := make([]string, 0, len(requested))
	for _, grantType := range requested {
		trimmed := strings.TrimSpace(grantType)
		if _, supported := supportedGrantTypes[trimmed]; !supported {
			return nil, fmt.Errorf("grant_type %q: %w", grantType, domainoauth.ErrInvalidClientMetadata)
		}
		if !containsGrantType(grantTypes, trimmed) {
			grantTypes = append(grantTypes, trimmed)
		}
	}

	return grantTypes, nil
}

func containsGrantType(grantTypes []string, want string) bool {
	for _, grantType := range grantTypes {
		if grantType == want {
			return true
		}
	}

	return false
}

// authorizationCodeRedirect returns the redirect with the code and the client's
// state, keeping any query the redirect URI already had.
func authorizationCodeRedirect(redirectURI string, code string, state string) string {
	return appendRedirectQuery(redirectURI, url.Values{"code": {code}, "state": {state}})
}

func authorizationErrorRedirect(redirectURI string, errorCode string, state string) string {
	return appendRedirectQuery(redirectURI, url.Values{"error": {errorCode}, "state": {state}})
}

func appendRedirectQuery(redirectURI string, values url.Values) string {
	parsed, err := url.Parse(redirectURI)
	if err != nil {
		return redirectURI
	}

	query := parsed.Query()
	for key, entries := range values {
		for _, entry := range entries {
			if entry == "" && key == "state" {
				continue
			}
			query.Set(key, entry)
		}
	}
	parsed.RawQuery = query.Encode()

	return parsed.String()
}

func optionalURL(raw string) (*string, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil, nil
	}
	if len(trimmed) > maxClientURILength {
		return nil, fmt.Errorf("url is longer than %d characters", maxClientURILength)
	}

	parsed, err := url.Parse(trimmed)
	if err != nil || parsed.Host == "" || (parsed.Scheme != "https" && parsed.Scheme != "http") {
		return nil, fmt.Errorf("%q is not an http(s) url", raw)
	}

	return &trimmed, nil
}

func optionalString(raw string) *string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return nil
	}

	return &trimmed
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
