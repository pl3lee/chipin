package server

import (
	"context"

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
}

type ServerInfoOutput struct {
	CacheControl string `header:"Cache-Control"`
	Body         ServerInfoBody
}

type Handler struct {
	config config.Config
}

func RegisterRoutes(api huma.API, cfg config.Config) {
	h := Handler{config: cfg}
	huma.Get(api, "/v1/server", h.info, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{
			"service":        ServiceName,
			"api_version":    APIVersion,
			"signup_mode":    string(domainuser.SignupModeOpen),
			"auth_providers": []string{authProviderGoogle},
		},
	}))
}

func (h Handler) info(context.Context, *struct{}) (*ServerInfoOutput, error) {
	out := &ServerInfoOutput{CacheControl: cacheControl}
	out.Body = ServerInfoBody{
		Service:       ServiceName,
		APIVersion:    APIVersion,
		SignupMode:    h.config.SignupMode.Resolved(),
		AuthProviders: AuthProviders(h.config),
	}

	return out, nil
}

// AuthProviders is the sign-in methods this server offers, in the order a client
// shows them. Google sign-in is always compiled in; Sign in with Apple joins it
// only when the server has the APPLE_* credentials, so a client hides the Apple
// button on every server that never set them.
func AuthProviders(cfg config.Config) []string {
	providers := make([]string, 0, 3)
	providers = append(providers, authProviderGoogle)
	if cfg.AppleSignInConfigured() {
		providers = append(providers, authProviderApple)
	}
	// App Review is last: it is a way in for one reviewer, not a method the
	// person choosing a server expects at the top of the list.
	if cfg.ReviewAccountConfigured() {
		providers = append(providers, authProviderReview)
	}

	return providers
}
