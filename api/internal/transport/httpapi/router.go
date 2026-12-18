package httpapi

import (
	"net/http"
	"net/url"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	activityapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/activity"
	authapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/auth"
	balancesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/balances"
	blocksapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/blocks"
	categoriesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/categories"
	conversionsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/conversions"
	csvexchangeapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/csvexchange"
	expensesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/expenses"
	friendsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/friends"
	fxapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/fx"
	groupsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/groups"
	healthapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/health"
	insightsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/insights"
	invitesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/invites"
	meapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/me"
	oauthapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/oauth"
	paymentsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/payments"
	peopleapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/people"
	pushapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/push"
	recurringapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/recurring"
	remindersapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/reminders"
	reportsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/reports"
	serverapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/server"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	telemetryapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/telemetry"
	mcpapi "github.com/pl3lee/chipin/api/internal/transport/mcp"
	mcpserver "github.com/pl3lee/chipin/api/internal/transport/mcp"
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
	authapi.RegisterRoutesWithConfig(api, cfg, deps.AppleSignIn, deps.AuthService, deps.SignInMethodService)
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
