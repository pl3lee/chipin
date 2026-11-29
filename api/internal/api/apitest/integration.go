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
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pl3lee/chipin/api/internal/api"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	ratelimitgateway "github.com/pl3lee/chipin/api/internal/gateway/ratelimit"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	accountrepo "github.com/pl3lee/chipin/api/internal/repository/account"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	agentauthrepo "github.com/pl3lee/chipin/api/internal/repository/agent_auth"
	apikeyrepo "github.com/pl3lee/chipin/api/internal/repository/api_key"
	appleidentityrepo "github.com/pl3lee/chipin/api/internal/repository/appleidentity"
	conversionrepo "github.com/pl3lee/chipin/api/internal/repository/conversion"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	sessionrepo "github.com/pl3lee/chipin/api/internal/repository/session"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	accountservice "github.com/pl3lee/chipin/api/internal/service/account"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	agentauthservice "github.com/pl3lee/chipin/api/internal/service/agent_auth"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	insightsservice "github.com/pl3lee/chipin/api/internal/service/insights"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/redis/go-redis/v9"
	"github.com/stretchr/testify/require"
)

const IntegrationSecret = "integration-secret"
const MissingUUID = "019d37b7-ffff-7aaa-8aaa-ffffffffffff"

type Server struct {
	url  string
	pool *pgxpool.Pool
}

// Pool exposes the migrated database so a test can assert on rows no endpoint
// returns, such as a group that deletion removed.
func (s *Server) Pool() *pgxpool.Pool {
	return s.pool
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
		UploadDir:                 t.TempDir(),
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

	activityRepository := activityrepo.NewActivityRepository(queries, transactor)
	peopleRepository := peoplerepo.NewPeopleRepository(queries)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activityRepository)
	ledgerEntryRepository := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	// Balances are read without FX: the tests compare the balances themselves,
	// and a converted figure would need rates the tests do not control.
	balanceService := balanceservice.NewBalanceService(ledgerEntryRepository, nil)
	insightsService := insightsservice.NewInsightsService(ledgerEntryRepository, nil)
	peopleService := peopleservice.NewPeopleService(peopleRepository, groupRepository, activityRepository, balanceService)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceService)
	activityService := activityservice.NewActivityService(activityRepository)
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activityRepository)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	receipts := receiptstore.NewReceiptStore(cfg.UploadDir)
	expenseService := expenseservice.NewExpenseService(expenseRepository, recurringRepository, receipts, nil)
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activityRepository, ledgerEntryRepository)
	conversionService := conversionservice.NewConversionService(ledgerEntryRepository, conversionRepository, nil)
	recurringService := recurringservice.NewRecurringService(recurringRepository)
	exchangeService := csvexchangeservice.NewExchangeService(expenseRepository, groupService)
	accountService := accountservice.NewAccountService(accountrepo.NewAccountRepository(queries, transactor), sessionRepository, receipts)

	server := httptest.NewServer(api.New(cfg, api.Dependencies{
		AuthService:       authSvc,
		AccountService:    accountService,
		AgentAuthService:  agentAuthSvc,
		PeopleService:     peopleService,
		FriendsService:    peopleService,
		GroupService:      groupService,
		InviteService:     groupService,
		ActivityService:   activityService,
		ReminderService:   peopleService,
		BalanceService:    balanceService,
		InsightsService:   insightsService,
		ExpenseService:    expenseService,
		PaymentService:    expenseService,
		ConversionService: conversionService,
		RecurringService:  recurringService,
		CSVService:        exchangeService,
		LocalSession:      localSession,
	}))
	t.Cleanup(server.Close)

	return &Server{url: server.URL, pool: pool}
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
