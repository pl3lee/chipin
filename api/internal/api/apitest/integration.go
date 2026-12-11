//go:build integration
// +build integration

package apitest

import (
	"context"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	miniredis "github.com/alicebob/miniredis/v2"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pl3lee/chipin/api/internal/api"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	clientdocumentgateway "github.com/pl3lee/chipin/api/internal/gateway/clientdocument"
	expopushgateway "github.com/pl3lee/chipin/api/internal/gateway/expopush"
	ratelimitgateway "github.com/pl3lee/chipin/api/internal/gateway/ratelimit"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	accountrepo "github.com/pl3lee/chipin/api/internal/repository/account"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	connectgrantrepo "github.com/pl3lee/chipin/api/internal/repository/connectgrant"
	connectintentrepo "github.com/pl3lee/chipin/api/internal/repository/connectintent"
	conversionrepo "github.com/pl3lee/chipin/api/internal/repository/conversion"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	identityrepo "github.com/pl3lee/chipin/api/internal/repository/identity"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	oauthrepo "github.com/pl3lee/chipin/api/internal/repository/oauth"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	pushrepo "github.com/pl3lee/chipin/api/internal/repository/push"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	sessionrepo "github.com/pl3lee/chipin/api/internal/repository/session"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	accountservice "github.com/pl3lee/chipin/api/internal/service/account"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	insightsservice "github.com/pl3lee/chipin/api/internal/service/insights"
	oauthservice "github.com/pl3lee/chipin/api/internal/service/oauth"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	pushservice "github.com/pl3lee/chipin/api/internal/service/push"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/redis/go-redis/v9"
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

type ServerOptions struct {
	Apple                     AppleOptions
	LocalAuthBypass           bool
	ReviewAccountEmail        string
	ReviewAccountPasswordHash string
	SignupMode                domainuser.SignupMode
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

func WithReviewAccount(email string, passwordHash string) ServerOption {
	return func(options *ServerOptions) {
		options.ReviewAccountEmail = email
		options.ReviewAccountPasswordHash = passwordHash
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
	queries := sqlc.New(pool)

	miniRedis := miniredis.RunT(t)
	redisClient := redis.NewClient(&redis.Options{Addr: miniRedis.Addr()})
	t.Cleanup(func() { _ = redisClient.Close() })

	cfg := config.Config{
		AppEnv:                    "test",
		SessionTTL:                24 * time.Hour,
		E2EAuthSecret:             IntegrationSecret,
		LocalAuthBypass:           options.LocalAuthBypass,
		ReviewAccountEmail:        options.ReviewAccountEmail,
		ReviewAccountPasswordHash: options.ReviewAccountPasswordHash,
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
		OAuthAccessTokenTTL:       time.Hour,
		OAuthRefreshTokenTTL:      90 * 24 * time.Hour,
	}
	transactor := repositorydb.NewPgxTransactor(pool)
	userRepository := userrepo.NewUserRepository(queries)
	sessionRepository := sessionrepo.NewSessionRepository(redisClient)
	oauthRepository := oauthrepo.NewOAuthRepository(queries, transactor)
	signInRepository := identityrepo.NewSignInRepository(queries, transactor)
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
		oauthRepository,
		sessionRepository,
		nil,
		signInRepository,
		appleClient,
		domainuser.SignupPolicy{Mode: cfg.SignupMode, AllowedEmails: cfg.SignupAllowedEmails},
		cfg.SessionTTL,
		domainanalytics.Noop{},
	)
	reviewSignInService := authservice.NewReviewSignInService(
		authservice.ReviewAccount{
			Email:        cfg.ReviewAccountEmail,
			PasswordHash: cfg.ReviewAccountPasswordHash,
		},
		ratelimitgateway.NewFailureCounter(redisClient),
		userRepository,
		signInRepository,
		sessionRepository,
		cfg.SessionTTL,
	)

	var localSession api.LocalSessionCreator
	if cfg.LocalAuthBypass {
		localBypassSvc := authservice.NewLocalBypassService(signInRepository, sessionRepository, cfg.SessionTTL)
		_, err := localBypassSvc.EnsureUser(context.Background())
		require.NoError(t, err)
		localSession = localBypassSvc
	}

	oauthSvc := oauthservice.NewOAuthService(
		oauthRepository,
		oauthRepository,
		oauthRepository,
		oauthRepository,
		oauthRepository,
		oauthRepository,
		clientdocumentgateway.NewGateway(cfg.AppEnv),
		cfg.PublicAppOrigin,
		cfg.OAuthAccessTokenTTL,
		cfg.OAuthRefreshTokenTTL,
	)

	activityRepository := activityrepo.NewActivityRepository(queries, transactor)
	peopleRepository := peoplerepo.NewPeopleRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activityRepository)
	ledgerEntryRepository := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	// Balances are read without FX: the tests compare the balances themselves,
	// and a converted figure would need rates the tests do not control.
	balanceService := balanceservice.NewBalanceService(ledgerEntryRepository, nil)
	insightsService := insightsservice.NewInsightsService(ledgerEntryRepository, nil)
	peopleService := peopleservice.NewPeopleService(peopleRepository, groupRepository, activityRepository, balanceService)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceService, domainanalytics.Noop{})
	activityService := activityservice.NewActivityService(activityRepository)
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activityRepository)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	receipts := receiptstore.NewReceiptStore(cfg.UploadDir)
	expenseService := expenseservice.NewExpenseService(expenseRepository, recurringRepository, receipts, nil, domainanalytics.Noop{})
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activityRepository, ledgerEntryRepository)
	conversionService := conversionservice.NewConversionService(ledgerEntryRepository, conversionRepository, nil)
	recurringService := recurringservice.NewRecurringService(recurringRepository)
	pushService := pushservice.NewPushService(
		pushrepo.NewPushRepository(queries, transactor),
		expopushgateway.NewGateway(expopushgateway.Config{}),
	)
	exchangeService := csvexchangeservice.NewExchangeService(expenseRepository, groupService)
	accountService := accountservice.NewAccountService(accountrepo.NewAccountRepository(queries, transactor), sessionRepository, receipts, appleClient)
	signInMethodService := signinmethodservice.NewSignInMethodService(
		signInRepository,
		connectintentrepo.NewConnectIntentRepository(redisClient),
		connectgrantrepo.NewConnectGrantRepository(redisClient),
	)

	server := httptest.NewServer(api.New(cfg, api.Dependencies{
		AuthService:         authSvc,
		AccountService:      accountService,
		OAuthService:        oauthSvc,
		PeopleService:       peopleService,
		FriendsService:      peopleService,
		GroupService:        groupService,
		InviteService:       groupService,
		ActivityService:     activityService,
		ReminderService:     peopleService,
		BalanceService:      balanceService,
		InsightsService:     insightsService,
		ExpenseService:      expenseService,
		PaymentService:      expenseService,
		ConversionService:   conversionService,
		RecurringService:    recurringService,
		PushService:         pushService,
		CSVService:          exchangeService,
		ReviewSignInService: reviewSignInService,
		SignInMethodService: signInMethodService,
		LocalSession:        localSession,
	}))
	t.Cleanup(server.Close)

	return &Server{
		url:             server.URL,
		pool:            pool,
		miniRedis:       miniRedis,
		oauth:           oauthRepository,
		accessTokenTTL:  cfg.OAuthAccessTokenTTL,
		refreshTokenTTL: cfg.OAuthRefreshTokenTTL,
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
