package main

import (
	"context"
	"fmt"
	"log"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/exaring/otelpgx"
	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/pl3lee/chipin/api/internal/api"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	clientdocumentgateway "github.com/pl3lee/chipin/api/internal/gateway/clientdocument"
	expopushgateway "github.com/pl3lee/chipin/api/internal/gateway/expopush"
	fxgateway "github.com/pl3lee/chipin/api/internal/gateway/fx"
	posthoggateway "github.com/pl3lee/chipin/api/internal/gateway/posthog"
	ratelimitgateway "github.com/pl3lee/chipin/api/internal/gateway/ratelimit"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	"github.com/pl3lee/chipin/api/internal/observability"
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
	"github.com/redis/go-redis/extra/redisotel/v9"
	"github.com/redis/go-redis/v9"
)

func main() {
	ctx := context.Background()
	cfg, err := config.Load()
	if err != nil {
		log.Fatal(err)
	}

	shutdown, err := observability.Setup(ctx, cfg)
	if err != nil {
		log.Fatal(err)
	}

	exitCode := 0
	if err := run(ctx, cfg); err != nil && err != http.ErrServerClosed {
		slog.Error("api stopped", "error", err)
		exitCode = 1
	}

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := shutdown(shutdownCtx); err != nil {
		log.Printf("shutdown observability: %v", err)
		if exitCode == 0 {
			exitCode = 1
		}
	}

	os.Exit(exitCode)
}

// closeAnalytics flushes the queued events on the way out, with a deadline so a
// slow PostHog never holds the process open.
func closeAnalytics(recorder domainanalytics.Recorder, enabled bool) {
	if !enabled {
		return
	}

	closeCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := recorder.Close(closeCtx); err != nil {
		slog.Warn("posthog shutdown flush failed", "error", err)
	}
}

func run(ctx context.Context, cfg config.Config) error {
	poolConfig, err := pgxpool.ParseConfig(cfg.PostgresDSN)
	if err != nil {
		return err
	}
	if cfg.OtelEnabled {
		poolConfig.ConnConfig.Tracer = otelpgx.NewTracer()
	}
	pool, err := pgxpool.NewWithConfig(ctx, poolConfig)
	if err != nil {
		return err
	}
	defer pool.Close()
	if cfg.OtelEnabled {
		if err := otelpgx.RecordStats(pool); err != nil {
			slog.Warn("record postgres stats failed", "error", err)
		}
	}

	queries := sqlc.New(pool)
	redisClient := redis.NewClient(&redis.Options{Addr: cfg.RedisAddr, Password: cfg.RedisPass})
	defer func() { _ = redisClient.Close() }()
	if cfg.OtelEnabled {
		if err := redisotel.InstrumentTracing(redisClient); err != nil {
			slog.Warn("instrument redis tracing failed", "error", err)
		}
		if err := redisotel.InstrumentMetrics(redisClient); err != nil {
			slog.Warn("instrument redis metrics failed", "error", err)
		}
	}

	analytics := posthoggateway.New(posthoggateway.Config{
		ProjectToken: cfg.PostHogProjectToken,
		Host:         cfg.PostHogHost,
	})
	defer closeAnalytics(analytics, cfg.AnalyticsConfigured())

	transactor := repositorydb.NewPgxTransactor(pool)
	receiptStore := receiptstore.NewReceiptStore(cfg.UploadDir)
	accountRepository := accountrepo.NewAccountRepository(queries, transactor)
	userRepository := userrepo.NewUserRepository(queries)
	sessionRepository := sessionrepo.NewSessionRepository(redisClient)
	oauthRepository := oauthrepo.NewOAuthRepository(queries, transactor)
	activityRepository := activityrepo.NewActivityRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activityRepository)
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
	if appleClient.Configured() {
		slog.Info("apple sign-in enabled", "services_id", cfg.AppleServicesID)
	} else if appleClient.ConfigError() != nil {
		slog.Warn("apple sign-in disabled by an unusable private key", "error", appleClient.ConfigError())
	}
	authSvc := authservice.NewAuthService(
		userRepository,
		oauthRepository,
		sessionRepository,
		groupRepository,
		signInRepository,
		appleClient,
		domainuser.SignupPolicy{Mode: cfg.SignupMode, AllowedEmails: cfg.SignupAllowedEmails},
		cfg.SessionTTL,
		analytics,
	)
	reviewSignIn := authservice.NewReviewSignInService(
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
	if cfg.ReviewAccountConfigured() {
		slog.Info("app review sign-in enabled")
	}

	var localSession api.LocalSessionCreator
	if cfg.LocalAuthBypass {
		localBypassSvc := authservice.NewLocalBypassService(signInRepository, sessionRepository, cfg.SessionTTL)
		bypassUser, err := localBypassSvc.EnsureUser(ctx)
		if err != nil {
			return fmt.Errorf("ensure local auth bypass user: %w", err)
		}
		slog.Warn("local auth bypass enabled", "user_id", bypassUser.ID, "email", bypassUser.Email)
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

	peopleRepository := peoplerepo.NewPeopleRepository(queries, transactor)
	ledgerEntryRepository := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	fxGateway := fxgateway.NewFXGateway(cfg.FXBaseURL, cfg.FXFallbackBaseURLs, redisClient, nil)
	balanceService := balanceservice.NewBalanceService(ledgerEntryRepository, fxGateway)
	insightsService := insightsservice.NewInsightsService(ledgerEntryRepository, fxGateway)
	peopleService := peopleservice.NewPeopleService(peopleRepository, groupRepository, activityRepository, balanceService)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceService, analytics)
	activityService := activityservice.NewActivityService(activityRepository)
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activityRepository)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	expenseService := expenseservice.NewExpenseService(expenseRepository, recurringRepository, receiptStore, fxGateway, analytics)
	accountService := accountservice.NewAccountService(accountRepository, sessionRepository, receiptStore, appleClient)
	signInMethodService := signinmethodservice.NewSignInMethodService(
		signInRepository,
		connectintentrepo.NewConnectIntentRepository(redisClient),
		connectgrantrepo.NewConnectGrantRepository(redisClient),
	)
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activityRepository, ledgerEntryRepository)
	conversionService := conversionservice.NewConversionService(ledgerEntryRepository, conversionRepository, fxGateway)
	recurringService := recurringservice.NewRecurringService(recurringRepository)
	pushService := pushservice.NewPushService(
		pushrepo.NewPushRepository(queries, transactor),
		expopushgateway.NewGateway(expopushgateway.Config{
			URL:         cfg.ExpoPushURL,
			AccessToken: cfg.ExpoAccessToken,
		}),
	)
	exchangeService := csvexchangeservice.NewExchangeService(expenseRepository, groupService)
	workerCtx, stopWorkers := context.WithCancel(ctx)
	defer stopWorkers()
	go recurringService.Run(workerCtx)
	go accountService.Run(workerCtx)
	if cfg.PushNotifications {
		go pushService.Run(workerCtx)
	}

	handler := api.New(cfg, api.Dependencies{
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
		FXService:           fxGateway,
		InsightsService:     insightsService,
		ExpenseService:      expenseService,
		PaymentService:      expenseService,
		ConversionService:   conversionService,
		RecurringService:    recurringService,
		PushService:         pushService,
		CSVService:          exchangeService,
		ReviewSignInService: reviewSignIn,
		SignInMethodService: signInMethodService,
		LocalSession:        localSession,
		Analytics:           analytics,
	})
	server := &http.Server{Addr: cfg.AppAddr, Handler: handler, ReadHeaderTimeout: 10 * time.Second}
	serveErr := make(chan error, 1)
	go func() { serveErr <- server.ListenAndServe() }()
	slog.Info("api listening", "addr", cfg.AppAddr)

	// A deploy or a Ctrl-C stops the process with a signal: drain the requests,
	// then let the deferred flush send whatever analytics is still queued.
	signalCtx, stopSignals := signal.NotifyContext(ctx, os.Interrupt, syscall.SIGTERM)
	defer stopSignals()

	select {
	case err := <-serveErr:
		return err
	case <-signalCtx.Done():
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if err := server.Shutdown(shutdownCtx); err != nil {
			return fmt.Errorf("shut down api: %w", err)
		}
		return nil
	}
}
