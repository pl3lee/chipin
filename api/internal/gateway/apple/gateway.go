// Package apple speaks to Apple's Sign in with Apple endpoints: the web
// authorization redirect, the authorization-code exchange, the identity-token
// signing keys, and token revocation.
package apple

import (
	"context"
	"crypto/ecdsa"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// DefaultBaseURL is Apple's identity service.
const DefaultBaseURL = "https://appleid.apple.com"

const requestTimeout = 10 * time.Second

// Config is the server's Sign in with Apple configuration. A server without
// every value runs with Apple sign-in off.
type Config struct {
	// BaseURL is Apple's identity service; tests point it at a fake.
	BaseURL       string
	BundleID      string
	KeyID         string
	PrivateKeyPEM string
	RedirectURL   string
	ServicesID    string
	TeamID        string
}

// Identity is one verified Sign in with Apple authorization.
type Identity struct {
	Subject        string
	Email          string
	EmailVerified  bool
	IsPrivateEmail bool
	ClientID       string
	RefreshToken   string
}

// AuthorizationInput is the web sign-in's one-time state and nonce.
type AuthorizationInput struct {
	Nonce string
	State string
}

// WebSignInInput finishes the web flow: the code Apple posted back and the nonce
// this server sent with the authorization.
type WebSignInInput struct {
	Code  string
	Nonce string
}

// NativeSignInInput finishes the app flow: the code and identity token the app
// received, and the raw nonce it generated.
type NativeSignInInput struct {
	Code          string
	IdentityToken string
	RawNonce      string
}

type Client struct {
	baseURL     string
	bundleID    string
	httpClient  *http.Client
	keyErr      error
	keyID       string
	keys        *keyCache
	now         func() time.Time
	privateKey  *ecdsa.PrivateKey
	redirectURL string
	servicesID  string
	teamID      string
}

func NewClient(config Config) *Client {
	baseURL := strings.TrimRight(strings.TrimSpace(config.BaseURL), "/")
	if baseURL == "" {
		baseURL = DefaultBaseURL
	}

	client := &Client{
		baseURL:     baseURL,
		bundleID:    strings.TrimSpace(config.BundleID),
		httpClient:  &http.Client{Timeout: requestTimeout},
		keyID:       strings.TrimSpace(config.KeyID),
		keys:        newKeyCache(),
		now:         func() time.Time { return time.Now().UTC() },
		redirectURL: strings.TrimSpace(config.RedirectURL),
		servicesID:  strings.TrimSpace(config.ServicesID),
		teamID:      strings.TrimSpace(config.TeamID),
	}

	// A server without the key runs with Apple sign-in off; it only has a
	// configuration error when a key was supplied and cannot be used.
	if strings.TrimSpace(config.PrivateKeyPEM) == "" {
		return client
	}

	privateKey, err := parsePrivateKey(config.PrivateKeyPEM)
	if err != nil {
		client.keyErr = err
		return client
	}
	client.privateKey = privateKey

	return client
}

// Configured reports whether this server can run Sign in with Apple.
func (c *Client) Configured() bool {
	return c.bundleID != "" &&
		c.keyErr == nil &&
		c.keyID != "" &&
		c.privateKey != nil &&
		c.redirectURL != "" &&
		c.servicesID != "" &&
		c.teamID != ""
}

// ConfigError is why Apple sign-in is off, when the credentials were provided
// but unusable.
func (c *Client) ConfigError() error {
	return c.keyErr
}

// AuthorizationURL is the web authorize redirect. Apple posts the authorization
// code back to the redirect URL because the flow asks for response_mode=form_post.
func (c *Client) AuthorizationURL(input AuthorizationInput) string {
	query := url.Values{
		"client_id":     {c.servicesID},
		"nonce":         {input.Nonce},
		"redirect_uri":  {c.redirectURL},
		"response_mode": {"form_post"},
		"response_type": {"code"},
		"scope":         {"name email"},
		"state":         {input.State},
	}

	return c.baseURL + "/auth/authorize?" + query.Encode()
}

// CompleteWebSignIn exchanges the code Apple posted back and verifies the
// identity token it returned, using the nonce bound to this sign-in.
func (c *Client) CompleteWebSignIn(ctx context.Context, input WebSignInInput) (Identity, error) {
	if !c.Configured() {
		return Identity{}, ErrUnconfigured
	}
	if strings.TrimSpace(input.Nonce) == "" {
		return Identity{}, ErrMissingNonce
	}

	exchanged, err := c.exchangeCode(ctx, c.servicesID, c.redirectURL, input.Code)
	if err != nil {
		return Identity{}, err
	}

	claims, err := c.verifyIdentityToken(ctx, exchanged.IDToken, identityTokenExpectation{
		Audience:     c.servicesID,
		Nonce:        input.Nonce,
		RequireNonce: true,
	})
	if err != nil {
		return Identity{}, err
	}

	return identityFromClaims(claims, exchanged.RefreshToken, c.servicesID), nil
}

// CompleteNativeSignIn verifies the identity token an Apple app received, then
// exchanges its authorization code so the server can revoke the token later. The
// app sends the raw nonce and Apple puts its SHA-256 digest in the token.
func (c *Client) CompleteNativeSignIn(ctx context.Context, input NativeSignInInput) (Identity, error) {
	if !c.Configured() {
		return Identity{}, ErrUnconfigured
	}
	if strings.TrimSpace(input.RawNonce) == "" {
		return Identity{}, ErrMissingNonce
	}

	claims, err := c.verifyIdentityToken(ctx, input.IdentityToken, identityTokenExpectation{
		Audience:     c.bundleID,
		Nonce:        HashNonce(input.RawNonce),
		RequireNonce: true,
	})
	if err != nil {
		return Identity{}, err
	}

	// Native apps have no return URL on the code exchange.
	exchanged, err := c.exchangeCode(ctx, c.bundleID, "", input.Code)
	if err != nil {
		return Identity{}, err
	}

	// Apple returns the identity token of the code's own authorization. Checking
	// it keeps a code from another account from becoming this identity's refresh
	// token, which a later account deletion would then revoke. Apple's token for
	// a native code exchange carries no nonce claim, so one that does must still
	// name this sign-in, and a missing one is accepted.
	exchangedClaims, err := c.verifyIdentityToken(ctx, exchanged.IDToken, identityTokenExpectation{
		Audience:     c.bundleID,
		Nonce:        HashNonce(input.RawNonce),
		RequireNonce: false,
	})
	if err != nil {
		return Identity{}, fmt.Errorf("verify exchanged identity token: %w", err)
	}
	if exchangedClaims.Subject != claims.Subject {
		return Identity{}, fmt.Errorf("%w: %q", ErrIdentityMismatch, exchangedClaims.Subject)
	}

	return identityFromClaims(claims, exchanged.RefreshToken, c.bundleID), nil
}

// RevokeRefreshToken tells Apple to invalidate the refresh token one identity
// was issued, which is how a person's account deletion cuts the app's access.
func (c *Client) RevokeRefreshToken(ctx context.Context, clientID string, refreshToken string) error {
	if !c.Configured() {
		return ErrUnconfigured
	}
	if strings.TrimSpace(clientID) == "" || strings.TrimSpace(refreshToken) == "" {
		return nil
	}

	secret, err := c.clientSecret(clientID)
	if err != nil {
		return err
	}

	form := url.Values{
		"client_id":       {clientID},
		"client_secret":   {secret},
		"token":           {refreshToken},
		"token_type_hint": {"refresh_token"},
	}
	response, err := c.postForm(ctx, "/auth/revoke", form)
	if err != nil {
		return err
	}
	defer func() { _ = response.Body.Close() }()

	if response.StatusCode != http.StatusOK {
		return fmt.Errorf("%w: revoke returned %s", ErrProviderFailure, response.Status)
	}

	return nil
}

type tokenResponse struct {
	Error        string `json:"error"`
	IDToken      string `json:"id_token"`
	RefreshToken string `json:"refresh_token"`
}

func (c *Client) exchangeCode(ctx context.Context, clientID string, redirectURI string, code string) (tokenResponse, error) {
	if strings.TrimSpace(code) == "" {
		return tokenResponse{}, fmt.Errorf("%w: empty authorization code", ErrInvalidGrant)
	}

	secret, err := c.clientSecret(clientID)
	if err != nil {
		return tokenResponse{}, err
	}

	form := url.Values{
		"client_id":     {clientID},
		"client_secret": {secret},
		"code":          {code},
		"grant_type":    {"authorization_code"},
	}
	if redirectURI != "" {
		form.Set("redirect_uri", redirectURI)
	}

	response, err := c.postForm(ctx, "/auth/token", form)
	if err != nil {
		return tokenResponse{}, err
	}
	defer func() { _ = response.Body.Close() }()

	body, err := io.ReadAll(io.LimitReader(response.Body, 1<<20))
	if err != nil {
		return tokenResponse{}, fmt.Errorf("%w: read token response: %w", ErrProviderFailure, err)
	}

	var exchanged tokenResponse
	if unmarshalErr := json.Unmarshal(body, &exchanged); unmarshalErr != nil {
		return tokenResponse{}, fmt.Errorf("%w: decode token response: %w", ErrProviderFailure, unmarshalErr)
	}
	if response.StatusCode == http.StatusBadRequest && exchanged.Error == "invalid_grant" {
		return tokenResponse{}, fmt.Errorf("%w: token exchange returned %s %s", ErrInvalidGrant, response.Status, exchanged.Error)
	}
	if response.StatusCode != http.StatusOK || exchanged.Error != "" {
		return tokenResponse{}, fmt.Errorf("%w: token exchange returned %s %s", ErrProviderFailure, response.Status, exchanged.Error)
	}
	if strings.TrimSpace(exchanged.IDToken) == "" {
		return tokenResponse{}, fmt.Errorf("%w: token response has no identity token", ErrProviderFailure)
	}

	return exchanged, nil
}

func (c *Client) postForm(ctx context.Context, path string, form url.Values) (*http.Response, error) {
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.baseURL+path, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, fmt.Errorf("%w: build request: %w", ErrProviderFailure, err)
	}
	request.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	response, err := c.httpClient.Do(request)
	if err != nil {
		return nil, fmt.Errorf("%w: %s: %w", ErrProviderFailure, path, err)
	}

	return response, nil
}

func identityFromClaims(claims identityTokenClaims, refreshToken string, clientID string) Identity {
	return Identity{
		Subject:        claims.Subject,
		Email:          claims.Email,
		EmailVerified:  bool(claims.EmailVerified),
		IsPrivateEmail: bool(claims.IsPrivateEmail),
		ClientID:       clientID,
		RefreshToken:   refreshToken,
	}
}
