// Package app is the API server's one composition root. cmd/api serves what it
// builds and the integration harness serves the same handler over fakes, so a
// dependency the server gains arrives in both at once.
package app

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"

	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	avatarstore "github.com/pl3lee/chipin/api/internal/gateway/avatarstore"
	clientdocumentgateway "github.com/pl3lee/chipin/api/internal/gateway/clientdocument"
	emailgateway "github.com/pl3lee/chipin/api/internal/gateway/email"
	expopushgateway "github.com/pl3lee/chipin/api/internal/gateway/expopush"
	fxgateway "github.com/pl3lee/chipin/api/internal/gateway/fx"
	posthoggateway "github.com/pl3lee/chipin/api/internal/gateway/posthog"
	ratelimitgateway "github.com/pl3lee/chipin/api/internal/gateway/ratelimit"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	reportwebhook "github.com/pl3lee/chipin/api/internal/gateway/reportwebhook"
	telemetrygateway "github.com/pl3lee/chipin/api/internal/gateway/telemetry"
	"github.com/pl3lee/chipin/api/internal/observability"
	accountrepo "github.com/pl3lee/chipin/api/internal/repository/account"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	blockrepo "github.com/pl3lee/chipin/api/internal/repository/block"
	connectgrantrepo "github.com/pl3lee/chipin/api/internal/repository/connectgrant"
	connectintentrepo "github.com/pl3lee/chipin/api/internal/repository/connectintent"
	conversionrepo "github.com/pl3lee/chipin/api/internal/repository/conversion"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	emailcoderepo "github.com/pl3lee/chipin/api/internal/repository/emailcode"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	identityrepo "github.com/pl3lee/chipin/api/internal/repository/identity"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	oauthrepo "github.com/pl3lee/chipin/api/internal/repository/oauth"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	pushrepo "github.com/pl3lee/chipin/api/internal/repository/push"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	reportrepo "github.com/pl3lee/chipin/api/internal/repository/report"
	sessionrepo "github.com/pl3lee/chipin/api/internal/repository/session"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	accountservice "github.com/pl3lee/chipin/api/internal/service/account"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	avatarservice "github.com/pl3lee/chipin/api/internal/service/avatar"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	blockservice "github.com/pl3lee/chipin/api/internal/service/block"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	insightsservice "github.com/pl3lee/chipin/api/internal/service/insights"
	oauthservice "github.com/pl3lee/chipin/api/internal/service/oauth"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	pushservice "github.com/pl3lee/chipin/api/internal/service/push"
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
	reportservice "github.com/pl3lee/chipin/api/internal/service/report"
	signincodeservice "github.com/pl3lee/chipin/api/internal/service/signincode"
	signinmethodservice "github.com/pl3lee/chipin/api/internal/service/signinmethod"
	httpapi "github.com/pl3lee/chipin/api/internal/transport/httpapi"
)

// FXGateway is the exchange-rate source the balance, insight, expense and
// conversion services convert with.
type FXGateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

type EmailGateway interface {
	SendSignInCode(ctx context.Context, address, code string) error
}

// Options swaps the gateways a test cannot build from configuration. Every field
// left nil is built the way a deployed server builds it.
type Options struct {
	// Analytics receives product events and unexpected server errors.
	Analytics domainanalytics.Recorder
	// FX supplies the exchange rates. Nil builds the gateway cfg names.
	FX           FXGateway
	EmailGateway EmailGateway
}

// App is the wired server: the handler to serve, the analytics recorder to
// flush on the way out, and the background workers to start.
type App struct {
	Handler   http.Handler
	Analytics domainanalytics.Recorder
	Workers   Workers
}

// Workers are the loops that keep running beside the HTTP server. The caller
// starts them in their own goroutines and stops them by cancelling the context.
type Workers struct {
	Recurring Runner
	Account   Runner
	// Push is nil when PUSH_NOTIFICATIONS is off.
	Push Runner
}

// Runner is one background loop.
type Runner interface {
	Run(ctx context.Context)
}

// All lists the workers this server runs, push included only when it is on.
func (w Workers) All() []Runner {
	runners := []Runner{w.Recurring, w.Account}
	if w.Push != nil {
		runners = append(runners, w.Push)
	}

	return runners
}

// posthogRecorder builds the PostHog recorder only when the resolved
// telemetry settings route events or errors to PostHog; every other server
// gets the no-op recorder and constructs no client.
func posthogRecorder(cfg config.Config) domainanalytics.Recorder {
	if !strings.EqualFold(strings.TrimSpace(cfg.TelemetryProvider), "posthog") || (!cfg.TelemetryEvents && !cfg.TelemetryErrors) {
		return domainanalytics.Noop{}
	}

	return posthoggateway.New(posthoggateway.Config{
		ProjectToken: cfg.PostHogProjectToken,
		Host:         cfg.PostHogHost,
		Environment:  cfg.TelemetryEnvironment,
		Release:      cfg.TelemetryRelease,
	})
}

// Build wires the repositories, services, gateways and HTTP handler over the
// pool and Redis client. It opens nothing and starts nothing: the caller owns
// both connections, serves the handler and runs the workers.
func Build(
	ctx context.Context,
	cfg config.Config,
	pool *pgxpool.Pool,
	redisClient redis.Cmdable,
	options Options,
) (App, error) {
	queries := sqlc.New(pool)
	analytics := options.Analytics
	if analytics == nil {
		analytics = telemetrygateway.New(telemetrygateway.Config{
			Provider:    cfg.TelemetryProvider,
			Events:      cfg.TelemetryEvents,
			Errors:      cfg.TelemetryErrors,
			Environment: cfg.TelemetryEnvironment,
			Release:     cfg.TelemetryRelease,
			PostHog:     posthogRecorder(cfg),
			Signal:      observability.Signal,
		})
	}

	transactor := repositorydb.NewPgxTransactor(pool)
	receiptStore := receiptstore.NewReceiptStore(cfg.UploadDir)
	avatarStore := avatarstore.NewAvatarStore(cfg.UploadDir)
	accountRepository := accountrepo.NewAccountRepository(queries, transactor)
	userRepository := userrepo.NewUserRepository(queries)
	sessionRepository := sessionrepo.NewSessionRepository(redisClient)
	oauthRepository := oauthrepo.NewOAuthRepository(queries, transactor)
	activityRepository := activityrepo.NewActivityRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activityRepository)
	signInRepository := identityrepo.NewSignInRepository(queries, transactor)

	appleGateway := applegateway.NewClient(applegateway.Config{
		BaseURL:       cfg.AppleBaseURL,
		BundleID:      cfg.AppleBundleID,
		KeyID:         cfg.AppleKeyID,
		PrivateKeyPEM: cfg.ApplePrivateKey,
		RedirectURL:   cfg.AppleRedirectURL,
		ServicesID:    cfg.AppleServicesID,
		TeamID:        cfg.AppleTeamID,
	})
	if appleGateway.Configured() {
		slog.Info("apple sign-in enabled", "services_id", cfg.AppleServicesID)
	} else if appleGateway.ConfigError() != nil {
		slog.Warn("apple sign-in disabled by an unusable private key", "error", appleGateway.ConfigError())
	}
	if !cfg.LocalAuthBypass && !cfg.GoogleConfigured() && !appleGateway.Configured() && !cfg.EmailConfigured() {
		return App{}, errors.New("no sign-in method: the Apple key is unusable and neither Google nor SMTP is set")
	}

	var emailCodesService authservice.EmailSignInCodes
	if cfg.EmailConfigured() {
		gateway := options.EmailGateway
		if gateway == nil {
			gateway = emailgateway.NewEmailGateway(emailgateway.Config{Host: cfg.SMTPHost, Port: cfg.SMTPPort, TLS: cfg.SMTPTLS, Username: cfg.SMTPUsername, Password: cfg.SMTPPassword, From: cfg.EmailFrom})
		}
		emailCodesService = signincodeservice.NewSignInCodeService(emailcoderepo.NewSignInCodeRepository(redisClient), emailcoderepo.NewSendLimitRepository(redisClient), gateway)
	}
	reviewSignIn := authservice.NewReviewSignInService(
		authservice.ReviewAccount{Email: cfg.ReviewAccountEmail, Code: cfg.ReviewAccountCode},
		ratelimitgateway.NewFailureCounter(redisClient), userRepository, signInRepository, sessionRepository, cfg.SessionTTL,
	)
	authSvc := authservice.NewAuthService(
		userRepository,
		oauthRepository,
		sessionRepository,
		groupRepository,
		signInRepository,
		appleGateway,
		domainuser.SignupPolicy{Mode: cfg.SignupMode, AllowedEmails: cfg.SignupAllowedEmails},
		cfg.SessionTTL,
		analytics,
		emailCodesService,
		reviewSignIn,
	)
	if cfg.ReviewAccountConfigured() {
		slog.Info("app review sign-in enabled")
	}

	var localSession httpapi.LocalSessionCreator
	if cfg.LocalAuthBypass {
		localBypassSvc := authservice.NewLocalBypassService(signInRepository, sessionRepository, cfg.SessionTTL)
		bypassUser, err := localBypassSvc.EnsureUser(ctx)
		if err != nil {
			return App{}, fmt.Errorf("ensure local auth bypass user: %w", err)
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
	blockRepository := blockrepo.NewBlockRepository(queries)
	ledgerEntryRepository := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	fxGateway := options.FX
	if fxGateway == nil {
		fxGateway = fxgateway.NewFXGateway(cfg.FXBaseURL, cfg.FXFallbackBaseURLs, redisClient, nil)
	}
	balanceService := balanceservice.NewBalanceService(ledgerEntryRepository, fxGateway)
	insightsService := insightsservice.NewInsightsService(ledgerEntryRepository, fxGateway)
	peopleService := peopleservice.NewPeopleService(peopleRepository, groupRepository, activityRepository, balanceService, blockRepository)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceService, analytics, blockRepository)
	activityService := activityservice.NewActivityService(activityRepository)
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activityRepository, peopleRepository, groupRepository)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	expenseService := expenseservice.NewExpenseService(expenseRepository, receiptStore, fxGateway, analytics, blockRepository)
	accountService := accountservice.NewAccountService(accountRepository, sessionRepository, receiptStore, avatarStore, appleGateway)
	avatarService := avatarservice.NewAvatarService(userRepository, avatarStore)
	signInMethodService := signinmethodservice.NewSignInMethodService(
		signInRepository,
		connectintentrepo.NewConnectIntentRepository(redisClient),
		connectgrantrepo.NewConnectGrantRepository(redisClient),
		emailCodesService,
	)
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activityRepository, ledgerEntryRepository)
	conversionService := conversionservice.NewConversionService(ledgerEntryRepository, conversionRepository, fxGateway)
	recurringService := recurringservice.NewRecurringService(recurringRepository)
	reportService := reportservice.NewReportService(reportrepo.NewReportRepository(queries), reportwebhook.NewGateway(cfg.ReportWebhookURL))
	blockService := blockservice.NewBlockService(blockRepository)
	pushService := pushservice.NewPushService(
		pushrepo.NewPushRepository(queries, transactor),
		expopushgateway.NewGateway(expopushgateway.Config{
			URL:         cfg.ExpoPushURL,
			AccessToken: cfg.ExpoAccessToken,
		}),
	)
	exchangeService := csvexchangeservice.NewExchangeService(expenseRepository, groupService)

	workers := Workers{Recurring: recurringService, Account: accountService}
	if cfg.PushNotifications {
		workers.Push = pushService
	}

	handler := httpapi.New(cfg, httpapi.Dependencies{
		AuthService:         authSvc,
		AccountService:      accountService,
		AvatarService:       avatarService,
		OAuthService:        oauthSvc,
		PeopleService:       peopleService,
		FriendsService:      peopleService,
		MCPPeople:           peopleService,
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
		ReportService:       reportService,
		BlockService:        blockService,
		PushService:         pushService,
		CSVService:          exchangeService,
		SignInMethodService: signInMethodService,
		AppleSignIn:         appleGateway,
		LocalSession:        localSession,
		Analytics:           analytics,
	})

	return App{Handler: handler, Analytics: analytics, Workers: workers}, nil
}
