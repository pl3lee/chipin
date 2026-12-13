package server_test

import (
	"encoding/json"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	"github.com/pl3lee/chipin/api/internal/config"
	"github.com/stretchr/testify/require"
)

// serverInfoBodyFields decodes every field by hand so the test can tell an
// absent analytics key from a null one.
type serverInfoBodyFields struct {
	Analytics     json.RawMessage `json:"analytics"`
	APIVersion    int             `json:"api_version"`
	AuthProviders []string        `json:"auth_providers"`
	Service       string          `json:"service"`
	SignupMode    string          `json:"signup_mode"`
}

func TestServerRoutes_InfoAnnouncesNoAnalyticsWithoutAProjectToken(t *testing.T) {
	t.Parallel()

	handler := apitest.NewHumaHandler(func(api huma.API) {
		serverapi.RegisterRoutes(api, config.Config{}, nil)
	})

	var body serverInfoBodyFields
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(serverInfoBodyFields{
		Analytics:     json.RawMessage("null"),
		APIVersion:    1,
		AuthProviders: []string{"google"},
		Service:       "chipin",
		SignupMode:    "open",
	}, body))
}

func TestServerRoutes_InfoAnnouncesAnalyticsWithAProjectToken(t *testing.T) {
	t.Parallel()

	handler := apitest.NewHumaHandler(func(api huma.API) {
		serverapi.RegisterRoutes(api, config.Config{
			PostHogProjectToken: "phc_example",
			PostHogHost:         "https://us.i.posthog.com/",
			TelemetryProvider:   "posthog",
			TelemetryEvents:     true,
			TelemetryErrors:     true,
		}, nil)
	})

	var body serverapi.ServerInfoBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(serverapi.ServerInfoBody{
		Service:       "chipin",
		APIVersion:    1,
		SignupMode:    "open",
		AuthProviders: []string{"google"},
		Analytics: &serverapi.AnalyticsBody{
			PostHogToken: "phc_example",
			PostHogHost:  "https://us.i.posthog.com",
		},
		Telemetry: serverapi.TelemetryBody{
			Provider:     "posthog",
			Events:       true,
			Errors:       true,
			PostHogToken: "phc_example",
			PostHogHost:  "https://us.i.posthog.com",
		},
	}, body))
}
