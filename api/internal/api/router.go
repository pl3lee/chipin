package api

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	activityapi "github.com/pl3lee/chipin/api/internal/api/activity"
	authapi "github.com/pl3lee/chipin/api/internal/api/auth"
	balancesapi "github.com/pl3lee/chipin/api/internal/api/balances"
	blocksapi "github.com/pl3lee/chipin/api/internal/api/blocks"
	categoriesapi "github.com/pl3lee/chipin/api/internal/api/categories"
	conversionsapi "github.com/pl3lee/chipin/api/internal/api/conversions"
	csvexchangeapi "github.com/pl3lee/chipin/api/internal/api/csvexchange"
	expensesapi "github.com/pl3lee/chipin/api/internal/api/expenses"
	friendsapi "github.com/pl3lee/chipin/api/internal/api/friends"
	fxapi "github.com/pl3lee/chipin/api/internal/api/fx"
	groupsapi "github.com/pl3lee/chipin/api/internal/api/groups"
	healthapi "github.com/pl3lee/chipin/api/internal/api/health"
	insightsapi "github.com/pl3lee/chipin/api/internal/api/insights"
	invitesapi "github.com/pl3lee/chipin/api/internal/api/invites"
	mcpapi "github.com/pl3lee/chipin/api/internal/api/mcp"
	meapi "github.com/pl3lee/chipin/api/internal/api/me"
	oauthapi "github.com/pl3lee/chipin/api/internal/api/oauth"
	paymentsapi "github.com/pl3lee/chipin/api/internal/api/payments"
	peopleapi "github.com/pl3lee/chipin/api/internal/api/people"
	pushapi "github.com/pl3lee/chipin/api/internal/api/push"
	recurringapi "github.com/pl3lee/chipin/api/internal/api/recurring"
	remindersapi "github.com/pl3lee/chipin/api/internal/api/reminders"
	reportsapi "github.com/pl3lee/chipin/api/internal/api/reports"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	telemetryapi "github.com/pl3lee/chipin/api/internal/api/telemetry"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	mcpserver "github.com/pl3lee/chipin/api/internal/mcp"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

type Dependencies struct {
	AuthService sharedapi.AuthService
	// AppleSignIn is the server's one Sign in with Apple gateway: the web and
	// app sign-in flows, the token revocation on account deletion, and the
	// provider list all read it. Nil leaves Apple sign-in off.
	AppleSignIn         authapi.AppleIdentityProvider
	AccountService      meapi.AccountService
	OAuthService        oauthapi.Service
	PeopleService       peopleapi.Service
	FriendsService      friendsapi.Service
	MCPPeople           mcpserver.PeopleService
	GroupService        groupsapi.Service
	InviteService       invitesapi.Service
	ActivityService     activityapi.Service
	ReminderService     remindersapi.Service
	BalanceService      balancesapi.Service
	FXService           fxapi.Service
	InsightsService     insightsapi.Service
	ExpenseService      expensesapi.ExpenseService
	PaymentService      paymentsapi.PaymentService
	ConversionService   conversionsapi.Service
	RecurringService    recurringapi.RecurringService
	ReportService       reportsapi.Service
	BlockService        blocksapi.Service
	PushService         pushapi.Service
	CSVService          csvexchangeapi.Service
	ReviewSignInService sharedapi.ReviewSignInService
	SignInMethodService authapi.SignInMethodService
	LocalSession        LocalSessionCreator
	// Analytics is where product events and unexpected server errors go. Nil or
	// analytics.Noop means the server has analytics off.
	Analytics domainanalytics.Recorder
}

func RegisterRoutes(api huma.API, cfg config.Config, deps Dependencies) {
	api.OpenAPI().OnAddOperation = append(api.OpenAPI().OnAddOperation, documentModerationHeader)
	healthapi.RegisterRoutes(api)
	serverapi.RegisterRoutes(api, cfg, deps.AppleSignIn)
	telemetryapi.RegisterRoutes(api, cfg, deps.AuthService, deps.Analytics)
	authapi.RegisterRoutesWithConfig(api, cfg, deps.AppleSignIn, deps.AuthService, deps.ReviewSignInService, deps.SignInMethodService)
	meapi.RegisterRoutes(api, deps.AuthService, deps.AccountService)
	oauthapi.RegisterRoutes(api, deps.AuthService, deps.OAuthService)
	peopleapi.RegisterRoutes(api, deps.PeopleService, deps.AuthService)
	friendsapi.RegisterRoutes(api, deps.FriendsService, deps.AuthService)
	groupsapi.RegisterRoutes(api, deps.GroupService, deps.AuthService, cfg.PublicAppOrigin)
	invitesapi.RegisterRoutes(api, deps.InviteService, deps.AuthService, cfg.PublicAppOrigin)
	activityapi.RegisterRoutes(api, deps.ActivityService, deps.AuthService)
	remindersapi.RegisterRoutes(api, deps.ReminderService, deps.AuthService)
	balancesapi.RegisterRoutes(api, deps.BalanceService, deps.AuthService)
	expensesapi.RegisterRoutes(api, deps.AuthService, deps.ExpenseService)
	paymentsapi.RegisterRoutes(api, deps.AuthService, deps.PaymentService)
	conversionsapi.RegisterRoutes(api, deps.ConversionService, deps.AuthService)
	recurringapi.RegisterRoutes(api, deps.AuthService, deps.RecurringService)
	reportsapi.RegisterRoutes(api, deps.ReportService, deps.AuthService)
	blocksapi.RegisterRoutes(api, deps.BlockService, deps.AuthService)
	pushapi.RegisterRoutes(api, deps.PushService, deps.AuthService)
	categoriesapi.RegisterRoutes(api, deps.AuthService)
	fxapi.RegisterRoutes(api, deps.FXService, deps.AuthService)
	insightsapi.RegisterRoutes(api, deps.InsightsService, deps.AuthService)
	csvexchangeapi.RegisterRoutes(api, deps.CSVService, deps.AuthService)
	sharedapi.ApplyOpenAPIExamples(api)
}

func New(cfg config.Config, deps Dependencies) http.Handler {
	router := chi.NewRouter()
	if cfg.OtelEnabled {
		router.Use(otelhttp.NewMiddleware(
			"http.server",
			otelhttp.WithFilter(func(r *http.Request) bool {
				return r.URL.Path != "/healthz"
			}),
		))
	}
	if deps.Analytics != nil {
		router.Use(analyticsMiddleware(deps.Analytics))
	}
	router.Use(requestLoggingMiddleware)
	router.Use(moderationMiddleware)
	router.Use(recoveryMiddleware)
	// The challenge wraps every layer that can answer 401, so the header comes
	// from one place whatever wrote the status: this middleware, a route handler
	// or the MCP mount.
	router.Use(oauthapi.WWWAuthenticateMiddleware(cfg.PublicAppOrigin))
	if cfg.LocalAuthBypass && deps.LocalSession != nil {
		router.Use(localAuthBypassMiddleware(deps.LocalSession))
	}
	router.Use(sharedapi.AgentScopeMiddleware(deps.AuthService))

	apiConfig := huma.DefaultConfig("ChipIn API", "0.1.0")
	publicOrigin := strings.TrimRight(strings.TrimSpace(cfg.PublicAppOrigin), "/")
	publicHost := publicAppHost(publicOrigin)
	if publicHost != "" {
		apiConfig.Servers = []*huma.Server{{URL: publicOrigin}}
		router.Use(publicAppHostMiddleware(publicHost))
	}

	humaAPI := humachi.New(router, apiConfig)
	RegisterRoutes(humaAPI, cfg, deps)
	oauthapi.RegisterRawRoutes(router, oauthapi.NewAgentHandler(deps.OAuthService, cfg.PublicAppOrigin, oauthapi.SupportedScopes))
	mcpapi.RegisterRoutes(router, deps.AuthService, mcpserver.Services{
		People:      deps.MCPPeople,
		Groups:      deps.GroupService,
		Balances:    deps.BalanceService,
		Expenses:    deps.ExpenseService,
		Payments:    deps.PaymentService,
		Conversions: deps.ConversionService,
		Activity:    deps.ActivityService,
	})
	return router
}

func publicAppHost(origin string) string {
	parsed, err := url.Parse(strings.TrimSpace(origin))
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return ""
	}

	return parsed.Host
}

func publicAppHostMiddleware(host string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			r.Host = host
			next.ServeHTTP(w, r)
		})
	}
}
