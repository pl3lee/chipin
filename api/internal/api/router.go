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
	recurringapi "github.com/pl3lee/chipin/api/internal/api/recurring"
	remindersapi "github.com/pl3lee/chipin/api/internal/api/reminders"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	mcpserver "github.com/pl3lee/chipin/api/internal/mcp"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

type Dependencies struct {
	AuthService          sharedapi.AuthService
	AccountService       meapi.AccountService
	OAuthService         oauthapi.Service
	PeopleService        peopleapi.Service
	FriendsService       friendsapi.Service
	GroupService         groupsapi.Service
	InviteService        invitesapi.Service
	ActivityService      activityapi.Service
	ReminderService      remindersapi.Service
	BalanceService       balancesapi.Service
	FXService            fxapi.Service
	InsightsService      insightsapi.Service
	ExpenseService       expensesapi.ExpenseService
	ItemizedDraftService *expenseservice.ItemizedDraftServiceImpl
	PaymentService       paymentsapi.PaymentService
	ConversionService    conversionsapi.Service
	RecurringService     recurringapi.RecurringService
	CSVService           csvexchangeapi.Service
	ReviewSignInService  sharedapi.ReviewSignInService
	SignInMethodService  authapi.SignInMethodService
	LocalSession         LocalSessionCreator
	// Analytics is where product events and unexpected server errors go. Nil or
	// analytics.Noop means the server has analytics off.
	Analytics domainanalytics.Recorder
}

func RegisterRoutes(api huma.API, cfg config.Config, deps Dependencies) {
	healthapi.RegisterRoutes(api)
	serverapi.RegisterRoutes(api, cfg)
	authapi.RegisterRoutesWithConfig(api, cfg, deps.AuthService, deps.ReviewSignInService, deps.SignInMethodService)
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
	expensesapi.RegisterItemizedDraftRoutes(api, deps.AuthService, deps.ItemizedDraftService)
	paymentsapi.RegisterRoutes(api, deps.AuthService, deps.PaymentService)
	conversionsapi.RegisterRoutes(api, deps.ConversionService, deps.AuthService)
	recurringapi.RegisterRoutes(api, deps.AuthService, deps.RecurringService)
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
		People:       deps.FriendsService,
		Groups:       deps.GroupService,
		Balances:     deps.BalanceService,
		Expenses:     deps.ExpenseService,
		Drafts:       deps.ItemizedDraftService,
		PublicOrigin: publicOrigin,
		Payments:     deps.PaymentService,
		Conversions:  deps.ConversionService,
		Activity:     deps.ActivityService,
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
