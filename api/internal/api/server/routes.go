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
)

const cacheControl = "public, max-age=300"

type ServerInfoBody struct {
	Service       string                `json:"service"`
	APIVersion    int                   `json:"api_version"`
	SignupMode    domainuser.SignupMode `json:"signup_mode" enum:"open,invited"`
	AuthProviders []string              `json:"auth_providers"`
	Analytics     *AnalyticsBody        `json:"analytics"`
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
	}

	return out, nil
}

// Analytics is where a client sends analytics for this server, or nil when the
// server has it off. The project token is the one switch: every client asks this
// server before it starts PostHog, so a self-hosted server that never set one
// sends nothing anywhere.
func Analytics(cfg config.Config) *AnalyticsBody {
	if !cfg.AnalyticsConfigured() {
		return nil
	}

	return &AnalyticsBody{
		PostHogToken: strings.TrimSpace(cfg.PostHogProjectToken),
		PostHogHost:  strings.TrimRight(strings.TrimSpace(cfg.PostHogHost), "/"),
	}
}

// AuthProviders is the sign-in methods this server offers, in the order a client
// shows them. Google sign-in is always compiled in; Sign in with Apple joins it
// only when appleSignIn can actually run the flow, so a client hides the Apple
// button on a server whose credentials are missing or unusable.
func AuthProviders(cfg config.Config, appleSignIn AppleSignIn) []string {
	providers := make([]string, 0, 3)
	providers = append(providers, authProviderGoogle)
	if appleSignIn != nil && appleSignIn.Configured() {
		providers = append(providers, authProviderApple)
	}
	// App Review is last: it is a way in for one reviewer.
	if cfg.ReviewAccountConfigured() {
		providers = append(providers, authProviderReview)
	}

	return providers
}
