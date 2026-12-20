//go:build integration
// +build integration

package apitest

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	miniredis "github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pl3lee/chipin/api/internal/app"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	oauthrepo "github.com/pl3lee/chipin/api/internal/repository/oauth"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const IntegrationSecret = "integration-secret"
const MissingUUID = "019d37b7-ffff-7aaa-8aaa-ffffffffffff"

type Server struct {
	url             string
	pool            *pgxpool.Pool
	miniRedis       *miniredis.Miniredis
	oauth           *oauthrepo.RepositoryImpl
	accessTokenTTL  time.Duration
	refreshTokenTTL time.Duration
	uploadDir       string
}

// Pool exposes the migrated database so a test can assert on rows no endpoint
// returns, such as a group that deletion removed.
func (s *Server) Pool() *pgxpool.Pool {
	return s.pool
}

// StopRedis takes the session and attempt stores down, which a test uses to
// prove a route that depends on them refuses instead of guessing.
func (s *Server) StopRedis() {
	s.miniRedis.Close()
}

// AdvanceRedis moves the session and attempt stores forward, so a test can
// watch a rate-limit window end without sleeping.
func (s *Server) AdvanceRedis(ahead time.Duration) {
	s.miniRedis.FastForward(ahead)
}

// RedisTTL reports the time to live of a key the server keeps in Redis.
func (s *Server) RedisTTL(key string) time.Duration {
	return s.miniRedis.TTL(key)
}

// URL is the server's base address.
func (s *Server) URL() string {
	return s.url
}

// UploadDir is the temporary upload directory the server stores files in.
func (s *Server) UploadDir() string {
	return s.uploadDir
}

type ServerOptions struct {
	Apple              AppleOptions
	LocalAuthBypass    bool
	ReviewAccountEmail string
	ReviewAccountCode  string
	SignupMode         domainuser.SignupMode
	EmailGateway       app.EmailGateway
	ReportWebhookURL   string
	GoogleDisabled     bool
}

func WithReportWebhookURL(url string) ServerOption {
	return func(options *ServerOptions) { options.ReportWebhookURL = url }
}

// AppleOptions points the server at a fake Apple identity service, so a test
// can drive the whole Sign in with Apple flow without Apple.
type AppleOptions struct {
	BaseURL         string
	BundleID        string
	FailureRedirect string
	KeyID           string
	PrivateKey      string
	RedirectURL     string
	ServicesID      string
	SuccessRedirect string
	TeamID          string
}

type ServerOption func(*ServerOptions)

func WithLocalAuthBypass() ServerOption {
	return func(options *ServerOptions) {
		options.LocalAuthBypass = true
	}
}

func WithReviewAccount(email string, code string) ServerOption {
	return func(options *ServerOptions) {
		options.ReviewAccountEmail = email
		options.ReviewAccountCode = code
	}
}

func WithSignupMode(mode domainuser.SignupMode) ServerOption {
	return func(options *ServerOptions) {
		options.SignupMode = mode
	}
}

func WithEmailGateway(gateway app.EmailGateway) ServerOption {
	return func(options *ServerOptions) { options.EmailGateway = gateway }
}

func WithoutGoogle() ServerOption {
	return func(options *ServerOptions) { options.GoogleDisabled = true }
}

func WithApple(apple AppleOptions) ServerOption {
	return func(options *ServerOptions) {
		options.Apple = apple
	}
}

type Client struct {
	server       *Server
	client       *http.Client
	SessionToken string
	UserID       string
	Email        string
	// NeedsOnboarding asks for a person who has not finished the flow.
	NeedsOnboarding bool
}

type TestSignInOptions struct {
	NeedsOnboarding bool
}

type TestSignInOption func(*TestSignInOptions)

// WithNeedsOnboarding asks for a new person who has not finished the flow; an
// existing person keeps the state they have.
func WithNeedsOnboarding() TestSignInOption {
	return func(options *TestSignInOptions) {
		options.NeedsOnboarding = true
	}
}

type TestSessionRequestBody struct {
	Email           string `json:"email"`
	Name            string `json:"name"`
	NeedsOnboarding bool   `json:"needs_onboarding"`
}

type TestSessionResponseBody struct {
	UserID       string `json:"user_id"`
	Email        string `json:"email"`
	Name         string `json:"name"`
	SessionToken string `json:"session_token"`
}

func NewServer(t *testing.T, opts ...ServerOption) *Server {
	t.Helper()

	var options ServerOptions
	for _, opt := range opts {
		opt(&options)
	}

	pool := testpostgres.NewPool(t)

	miniRedis := miniredis.RunT(t)
	redisClient := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = redisClient.Close() })

	cfg := config.Config{
		AppEnv:                    "test",
		SessionTTL:                24 * time.Hour,
		E2EAuthSecret:             IntegrationSecret,
		LocalAuthBypass:           options.LocalAuthBypass,
		ReviewAccountEmail:        options.ReviewAccountEmail,
		ReviewAccountCode:         options.ReviewAccountCode,
		GoogleClientID:            "integration-google-client",
		GoogleClientSecret:        "integration-google-secret",
		SignupMode:                options.SignupMode,
		AppleBaseURL:              options.Apple.BaseURL,
		AppleBundleID:             options.Apple.BundleID,
		AppleKeyID:                options.Apple.KeyID,
		ApplePrivateKey:           options.Apple.PrivateKey,
		AppleRedirectURL:          options.Apple.RedirectURL,
		AppleServicesID:           options.Apple.ServicesID,
		AppleTeamID:               options.Apple.TeamID,
		GoogleAuthSuccessRedirect: options.Apple.SuccessRedirect,
		GoogleAuthFailureRedirect: options.Apple.FailureRedirect,
		UploadDir:                 t.TempDir(),
		ReportWebhookURL:          options.ReportWebhookURL,
		OAuthAccessTokenTTL:       time.Hour,
		OAuthRefreshTokenTTL:      90 * 24 * time.Hour,
	}
	if options.GoogleDisabled {
		cfg.GoogleClientID = ""
		cfg.GoogleClientSecret = ""
	}
	if options.EmailGateway != nil || options.ReviewAccountEmail != "" {
		cfg.SMTPHost = "integration-mail"
	}
	if options.EmailGateway != nil {
		cfg.SMTPHost = "smtp.integration.test"
		cfg.SMTPPort = 2525
		cfg.SMTPTLS = config.SMTPTLSModeNone
		cfg.EmailFrom = "ChipIn <signin@example.test>"
	}
	// The harness mints OAuth grants and access tokens straight in the store,
	// which no service exposes, so it keeps its own handle on the repository.
	oauthRepository := oauthrepo.NewOAuthRepository(sqlc.New(pool), repositorydb.NewPgxTransactor(pool))

	// The harness has no reachable rate source, so every read falls back the way
	// it does when rates are missing: balances without a converted figure and
	// conversions refused.
	fxGateway := app.NewFXGatewayMock(t)
	fxGateway.EXPECT().
		GetRates(mock.Anything, mock.Anything).
		RunAndReturn(func(_ context.Context, base money.Currency) (domainfx.Rates, error) {
			return domainfx.Rates{}, domainfx.NoRateError{Currency: base}
		}).
		Maybe()

	application, err := app.Build(t.Context(), cfg, pool, redisClient, app.Options{
		Analytics:    domainanalytics.Noop{},
		FX:           fxGateway,
		EmailGateway: options.EmailGateway,
	})
	require.NoError(t, err)
	server := httptest.NewServer(application.Handler)
	t.Cleanup(server.Close)

	return &Server{
		url:             server.URL,
		pool:            pool,
		miniRedis:       miniRedis,
		oauth:           oauthRepository,
		accessTokenTTL:  cfg.OAuthAccessTokenTTL,
		refreshTokenTTL: cfg.OAuthRefreshTokenTTL,
		uploadDir:       cfg.UploadDir,
	}
}

// NewAgentGrant mints an OAuth grant for a person directly in the store, the way
// an approval would, so a test can act as a connected agent without driving the
// whole browser flow.
func (s *Server) NewAgentGrant(t *testing.T, userID string, scopes domainoauth.ScopeSet) domainoauth.Grant {
	t.Helper()

	parsed, err := uuid.Parse(userID)
	require.NoError(t, err)

	clientID, err := domainoauth.NewClientID()
	require.NoError(t, err)
	_, err = s.oauth.UpsertClient(context.Background(), domainoauth.Client{
		ID:           clientID,
		Kind:         domainoauth.ClientKindRegistered,
		Name:         "Test agent",
		RedirectURIs: []string{"https://agent.example.test/callback"},
		GrantTypes:   domainoauth.DefaultGrantTypes,
		IssuedAt:     time.Now().UTC(),
	})
	require.NoError(t, err)

	grant, err := s.oauth.CreateGrant(context.Background(), domainoauth.Grant{
		ID:        newTestID(t),
		UserID:    parsed,
		ClientID:  clientID,
		Scopes:    scopes,
		CreatedAt: time.Now().UTC(),
	})
	require.NoError(t, err)

	return grant
}

// NewAgentAccessToken mints a live access token for a grant and returns the raw
// value the request carries.
func (s *Server) NewAgentAccessToken(t *testing.T, grant domainoauth.Grant) string {
	t.Helper()

	secret, err := domainoauth.NewAccessToken()
	require.NoError(t, err)
	now := time.Now().UTC()
	_, err = s.oauth.CreateAccessToken(context.Background(), domainoauth.AccessToken{
		ID:        newTestID(t),
		GrantID:   grant.ID,
		TokenHash: secret.Hash,
		CreatedAt: now,
		ExpiresAt: now.Add(s.accessTokenTTL),
	})
	require.NoError(t, err)

	return secret.Raw
}

// NewAgentToken connects an agent to this signed-in person and returns the access
// token it presents.
func (c *Client) NewAgentToken(t *testing.T, scopes ...domainoauth.Scope) string {
	t.Helper()

	scopeSet := domainoauth.NewScopeSet(scopes...)
	if len(scopes) == 0 {
		scopeSet = domainoauth.AllScopes()
	}
	grant := c.server.NewAgentGrant(t, c.UserID, scopeSet)

	return c.server.NewAgentAccessToken(t, grant)
}

func newTestID(t *testing.T) uuid.UUID {
	t.Helper()

	id, err := uuid.NewV7()
	require.NoError(t, err)

	return id
}

// NewAuthenticatedClient signs a person in through the test sign-in.
func (s *Server) NewAuthenticatedClient(t *testing.T, email, name string, opts ...TestSignInOption) *Client {
	t.Helper()

	options := TestSignInOptions{}
	for _, option := range opts {
		option(&options)
	}

	client := &Client{
		server:          s,
		client:          &http.Client{},
		Email:           email,
		NeedsOnboarding: options.NeedsOnboarding,
	}

	var body TestSessionResponseBody
	resp := client.RequestJSON(t, http.MethodPost, "/test/auth/session", TestSessionRequestBody{
		Email:           email,
		Name:            name,
		NeedsOnboarding: options.NeedsOnboarding,
	}, &body, WithHeader("X-Test-Auth-Secret", IntegrationSecret))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.NotEmpty(t, body.UserID)
	require.Equal(t, email, body.Email)
	require.NotEmpty(t, body.SessionToken)
	client.UserID = body.UserID
	client.SessionToken = body.SessionToken

	return client
}

func (s *Server) RequestJSON(t *testing.T, client *http.Client, method, path string, body any, out any, opts ...RequestOption) *http.Response {
	t.Helper()
	return requestJSON(t, client, method, s.url+path, body, out, opts...)
}

func (c *Client) RequestJSON(t *testing.T, method, path string, body any, out any, opts ...RequestOption) *http.Response {
	t.Helper()
	requestOptions := opts
	if c.SessionToken != "" {
		requestOptions = append([]RequestOption{WithHeader("Authorization", "Bearer "+c.SessionToken)}, opts...)
	}
	return requestJSON(t, c.client, method, c.server.url+path, body, out, requestOptions...)
}

func (c *Client) ServerURL() string {
	return c.server.url
}

func (s *Server) RequestRaw(t *testing.T, client *http.Client, method, path string, body io.Reader, opts ...RequestOption) *http.Response {
	t.Helper()
	return requestRaw(t, client, method, s.url+path, body, opts...)
}

func (c *Client) RequestRaw(t *testing.T, method, path string, body io.Reader, opts ...RequestOption) *http.Response {
	t.Helper()
	requestOptions := opts
	if c.SessionToken != "" {
		requestOptions = append([]RequestOption{WithHeader("Authorization", "Bearer "+c.SessionToken)}, opts...)
	}
	return requestRaw(t, c.client, method, c.server.url+path, body, requestOptions...)
}
