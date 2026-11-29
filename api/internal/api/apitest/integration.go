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
	"github.com/pl3lee/chipin/api/internal/api"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	ratelimitgateway "github.com/pl3lee/chipin/api/internal/gateway/ratelimit"
	agentauthrepo "github.com/pl3lee/chipin/api/internal/repository/agent_auth"
	apikeyrepo "github.com/pl3lee/chipin/api/internal/repository/api_key"
	appleidentityrepo "github.com/pl3lee/chipin/api/internal/repository/appleidentity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	sessionrepo "github.com/pl3lee/chipin/api/internal/repository/session"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	agentauthservice "github.com/pl3lee/chipin/api/internal/service/agent_auth"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
)

const IntegrationSecret = "integration-secret"
const MissingUUID = "019d37b7-ffff-7aaa-8aaa-ffffffffffff"

type Server struct {
	url string
}

type ServerOptions struct {
	Apple           AppleOptions
	LocalAuthBypass bool
	SignupMode      domainuser.SignupMode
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

func WithSignupMode(mode domainuser.SignupMode) ServerOption {
	return func(options *ServerOptions) {
		options.SignupMode = mode
	}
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
	queries := sqlc.New(pool)

	miniRedis := miniredis.RunT(t)
	redisClient := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = redisClient.Close() })

	cfg := config.Config{
		AppEnv:                    "test",
		SessionTTL:                24 * time.Hour,
		E2EAuthSecret:             IntegrationSecret,
		LocalAuthBypass:           options.LocalAuthBypass,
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
	}
	transactor := repositorydb.NewPgxTransactor(pool)
	userRepository := userrepo.NewUserRepository(queries, transactor)
	sessionRepository := sessionrepo.NewSessionRepository(redisClient)
	apiKeyRepository := apikeyrepo.NewAPIKeyRepository(queries)
	appleIdentityRepository := appleidentityrepo.NewAppleIdentityRepository(queries, transactor)
	appleClient := applegateway.NewClient(applegateway.Config{
		BaseURL:       cfg.AppleBaseURL,
		BundleID:      cfg.AppleBundleID,
		KeyID:         cfg.AppleKeyID,
		PrivateKeyPEM: cfg.ApplePrivateKey,
		RedirectURL:   cfg.AppleRedirectURL,
		ServicesID:    cfg.AppleServicesID,
		TeamID:        cfg.AppleTeamID,
	})
	authSvc := authservice.NewAuthService(
		userRepository,
		apiKeyRepository,
		sessionRepository,
		nil,
		appleIdentityRepository,
		appleClient,
		domainuser.SignupPolicy{Mode: cfg.SignupMode, AllowedEmails: cfg.SignupAllowedEmails},
		cfg.SessionTTL,
	)

	var localSession api.LocalSessionCreator
	if cfg.LocalAuthBypass {
		localBypassSvc := authservice.NewLocalBypassService(userRepository, sessionRepository, cfg.SessionTTL)
		_, err := localBypassSvc.EnsureUser(context.Background())
		require.NoError(t, err)
		localSession = localBypassSvc
	}

	agentAuthRepository := agentauthrepo.NewAgentAuthRepository(queries, transactor)
	agentAuthSvc := agentauthservice.NewAgentAuthService(
		agentAuthRepository,
		agentAuthRepository,
		apiKeyRepository,
		ratelimitgateway.NewRedisRateLimiter(redisClient),
		cfg.AgentAuthRegistrationTTL,
	)

	server := httptest.NewServer(api.New(cfg, api.Dependencies{
		AuthService:      authSvc,
		AgentAuthService: agentAuthSvc,
		LocalSession:     localSession,
	}))
	t.Cleanup(server.Close)

	return &Server{url: server.URL}
}

func (s *Server) NewAuthenticatedClient(t *testing.T, email, name string) *Client {
	t.Helper()

	client := &Client{
		server: s,
		client: &http.Client{},
		Email:  email,
	}

	var body TestSessionResponseBody
	resp := client.RequestJSON(t, http.MethodPost, "/test/auth/session", map[string]string{
		"email": email,
		"name":  name,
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
