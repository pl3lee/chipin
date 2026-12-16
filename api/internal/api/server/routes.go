package server

import (
	"context"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

// ServiceName is what every ChipIn server answers for `service`. A client uses
// it to tell a ChipIn server apart from anything else that answers on the same
// address, such as a captive portal or a proxy.
const ServiceName = "chipin"

// APIVersion is the version of the server contract this build offers. It moves
// only when a client written for the previous version can no longer work.
const APIVersion = 1

const (
	authProviderApple  = "apple"
	authProviderGoogle = "google"
	authProviderReview = "review"
	authProviderEmail  = "email"
)

const cacheControl = "no-store"

type ServerInfoBody struct {
	Service       string                `json:"service"`
	APIVersion    int                   `json:"api_version"`
	SignupMode    domainuser.SignupMode `json:"signup_mode" enum:"open,invited"`
	AuthProviders []string              `json:"auth_providers"`
	Analytics     *AnalyticsBody        `json:"analytics"`
	Telemetry     TelemetryBody         `json:"telemetry"`
}

// AnalyticsBody is where a client sends product analytics and error reports for
// this server. It is null when the server has analytics off, and a client then
// sends nothing at all. The project token is a public client key: it is what
// lets the browser and the app report to the same project, and it can only
// ingest events, never read them.
type AnalyticsBody struct {
	PostHogToken string `json:"posthog_token"`
	PostHogHost  string `json:"posthog_host"`
}

// TelemetryBody is the server's resolved telemetry settings, safe to announce:
// the provider and its gates, a sampling rate, and the public PostHog
// destination only when a PostHog gate or replay needs it. It carries no
// collector address, header or private key.
type TelemetryBody struct {
	Provider     string  `json:"provider"`
	Events       bool    `json:"events"`
	Errors       bool    `json:"errors"`
	Logs         bool    `json:"logs"`
	ReplayRate   float64 `json:"replay_rate"`
	Environment  string  `json:"environment"`
	Release      string  `json:"release"`
	PostHogToken string  `json:"posthog_token"`
	PostHogHost  string  `json:"posthog_host"`
}

type ServerInfoOutput struct {
	CacheControl string `header:"Cache-Control"`
	Body         ServerInfoBody
}

// AppleSignIn reports whether this server can run Sign in with Apple. The
// gateway that answers it is the same one the sign-in flow uses, so the button
// a client shows matches the flow that will run.
type AppleSignIn interface {
	Configured() bool
}

type Handler struct {
	appleSignIn AppleSignIn
	config      config.Config
}

func RegisterRoutes(api huma.API, cfg config.Config, appleSignIn AppleSignIn) {
	h := Handler{appleSignIn: appleSignIn, config: cfg}
	huma.Get(api, "/v1/server", h.info, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{
			"service":        ServiceName,
			"api_version":    APIVersion,
			"signup_mode":    string(domainuser.SignupModeOpen),
			"auth_providers": []string{authProviderGoogle},
			"analytics":      nil,
			"telemetry": map[string]any{
				"provider": "off", "events": false, "errors": false, "logs": false,
				"replay_rate": 0, "environment": "local", "release": "unknown",
				"posthog_token": "", "posthog_host": "",
			},
		},
	}))
}

func (h Handler) info(context.Context, *struct{}) (*ServerInfoOutput, error) {
	out := &ServerInfoOutput{CacheControl: cacheControl}
	out.Body = ServerInfoBody{
		Service:       ServiceName,
		APIVersion:    APIVersion,
		SignupMode:    h.config.SignupMode.Resolved(),
		AuthProviders: AuthProviders(h.config, h.appleSignIn),
		Analytics:     Analytics(h.config),
		Telemetry:     Telemetry(h.config),
	}

	return out, nil
}

// Analytics is the legacy PostHog destination, announced only when both
// events and errors use PostHog. Updated clients read Telemetry instead.
func Analytics(cfg config.Config) *AnalyticsBody {
	if cfg.TelemetryProvider != "posthog" || !cfg.TelemetryEvents || !cfg.TelemetryErrors {
		return nil
	}
	token, host := postHogDestination(cfg)
	if token == "" {
		return nil
	}

	return &AnalyticsBody{
		PostHogToken: token,
		PostHogHost:  host,
	}
}

// Telemetry is the resolved telemetry posture for this server. Every field is
// always present; the public PostHog destination is empty unless the PostHog
// provider has a gate or replay that needs it.
func Telemetry(cfg config.Config) TelemetryBody {
	body := TelemetryBody{
		Provider:    cfg.TelemetryProvider,
		Events:      cfg.TelemetryEvents,
		Errors:      cfg.TelemetryErrors,
		Logs:        cfg.TelemetryLogs,
		Environment: cfg.TelemetryEnvironment,
		Release:     cfg.TelemetryRelease,
	}
	if cfg.TelemetryProvider == "posthog" {
		body.ReplayRate = cfg.TelemetryReplayRate
		if cfg.TelemetryEvents || cfg.TelemetryErrors || cfg.TelemetryReplayRate > 0 {
			body.PostHogToken, body.PostHogHost = postHogDestination(cfg)
		}
	}

	return body
}

func postHogDestination(cfg config.Config) (string, string) {
	token := strings.TrimSpace(cfg.PostHogProjectToken)
	host := strings.TrimRight(strings.TrimSpace(cfg.PostHogHost), "/")
	if token == "" || config.IsPersonalPostHogKey(token) || !config.ValidPostHogHost(host) {
		return "", ""
	}
	return token, host
}

// AuthProviders is the sign-in methods this server offers, in the order a client
// shows them. Google sign-in is always compiled in; Sign in with Apple joins it
// only when appleSignIn can actually run the flow, so a client hides the Apple
// button on a server whose credentials are missing or unusable.
func AuthProviders(cfg config.Config, appleSignIn AppleSignIn) []string {
	providers := make([]string, 0, 4)
	providers = append(providers, authProviderGoogle)
	if appleSignIn != nil && appleSignIn.Configured() {
		providers = append(providers, authProviderApple)
	}
	if cfg.EmailConfigured() {
		providers = append(providers, authProviderEmail)
	}
	// App Review is last: it is a way in for one reviewer.
	if cfg.ReviewAccountConfigured() {
		providers = append(providers, authProviderReview)
	}

	return providers
}
