package server_test

import (
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	"github.com/pl3lee/chipin/api/internal/config"
	"github.com/stretchr/testify/require"
)

type serverInfoTelemetryFields struct {
	Analytics json.RawMessage         `json:"analytics"`
	Telemetry serverapi.TelemetryBody `json:"telemetry"`
	Service   string                  `json:"service"`
}

func postHogConfig() config.Config {
	return config.Config{
		PostHogProjectToken:  "phc_example",
		PostHogHost:          "https://us.i.posthog.com/",
		TelemetryProvider:    "posthog",
		TelemetryEvents:      true,
		TelemetryErrors:      true,
		TelemetryReplayRate:  0.1,
		TelemetryEnvironment: "production",
		TelemetryRelease:     "sha123",
	}
}

func TestServerRoutes_InfoTelemetryPostHog(t *testing.T) {
	t.Parallel()

	handler := apitest.NewHumaHandler(func(api huma.API) {
		serverapi.RegisterRoutes(api, postHogConfig(), nil)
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
			Logs:         false,
			ReplayRate:   0.1,
			Environment:  "production",
			Release:      "sha123",
			PostHogToken: "phc_example",
			PostHogHost:  "https://us.i.posthog.com",
		},
	}, body))
}

func TestServerRoutes_InfoTelemetryOTLPNeverLeaksCollectorOrSecrets(t *testing.T) {
	t.Parallel()

	cfg := postHogConfig()
	cfg.TelemetryProvider = "otlp"
	cfg.TelemetryEvents = true
	cfg.TelemetryErrors = false
	cfg.TelemetryLogs = true
	cfg.TelemetryReplayRate = 0.5

	handler := apitest.NewHumaHandler(func(api huma.API) {
		serverapi.RegisterRoutes(api, cfg, nil)
	})

	var body serverInfoTelemetryFields
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "null", string(body.Analytics))
	require.Empty(t, cmp.Diff(serverapi.TelemetryBody{
		Provider:    "otlp",
		Events:      true,
		Errors:      false,
		Logs:        true,
		ReplayRate:  0,
		Environment: "production",
		Release:     "sha123",
	}, body.Telemetry))
}

func TestServerRoutes_InfoTelemetryLegacyOnlyWhenBothPostHogGatesOn(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		mutate     func(*config.Config)
		wantLegacy bool
		wantToken  string
		wantReplay float64
	}{
		{name: "both on", wantLegacy: true, wantToken: "phc_example", wantReplay: 0.1},
		{name: "events off", mutate: func(c *config.Config) { c.TelemetryEvents = false }, wantToken: "phc_example", wantReplay: 0.1},
		{name: "errors off", mutate: func(c *config.Config) { c.TelemetryErrors = false }, wantToken: "phc_example", wantReplay: 0.1},
		{name: "both off but replay on", mutate: func(c *config.Config) { c.TelemetryEvents, c.TelemetryErrors = false, false }, wantToken: "phc_example", wantReplay: 0.1},
		{name: "provider off", mutate: func(c *config.Config) { c.TelemetryProvider = "off" }},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()
			cfg := postHogConfig()
			if test.mutate != nil {
				test.mutate(&cfg)
			}
			handler := apitest.NewHumaHandler(func(api huma.API) {
				serverapi.RegisterRoutes(api, cfg, nil)
			})
			var body serverapi.ServerInfoBody
			resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
			require.Equal(t, http.StatusOK, resp.StatusCode)
			if test.wantLegacy {
				require.NotNil(t, body.Analytics)
			} else {
				require.Nil(t, body.Analytics)
			}
			require.Equal(t, test.wantToken, body.Telemetry.PostHogToken)
			if test.wantToken != "" {
				require.Equal(t, "https://us.i.posthog.com", body.Telemetry.PostHogHost)
			} else {
				require.Empty(t, body.Telemetry.PostHogHost)
			}
			require.Equal(t, test.wantReplay, body.Telemetry.ReplayRate)
		})
	}
}

func TestServerRoutes_InfoTelemetryAlwaysPresentWhenOff(t *testing.T) {
	t.Parallel()

	handler := apitest.NewHumaHandler(func(api huma.API) {
		serverapi.RegisterRoutes(api, config.Config{TelemetryProvider: "off", TelemetryEnvironment: "local", TelemetryRelease: "unknown"}, nil)
	})

	var body serverInfoTelemetryFields
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, "null", string(body.Analytics))
	require.Empty(t, cmp.Diff(serverapi.TelemetryBody{
		Provider:    "off",
		Environment: "local",
		Release:     "unknown",
	}, body.Telemetry))
}

func TestServerRoutes_InfoTelemetryNeverExposesAnUnsafePostHogHost(t *testing.T) {
	t.Parallel()

	cfg := postHogConfig()
	cfg.PostHogHost = "https://user:secretpass@us.i.posthog.com"

	handler := apitest.NewHumaHandler(func(api huma.API) {
		serverapi.RegisterRoutes(api, cfg, nil)
	})

	var body serverapi.ServerInfoBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(serverapi.ServerInfoBody{
		Service:       "chipin",
		APIVersion:    1,
		SignupMode:    "open",
		AuthProviders: []string{"google"},
		Telemetry: serverapi.TelemetryBody{
			Provider:    "posthog",
			Events:      true,
			Errors:      true,
			ReplayRate:  0.1,
			Environment: "production",
			Release:     "sha123",
		},
	}, body))
}

func TestServerRoutes_InfoTelemetryNeverEchoesAPersonalPostHogKey(t *testing.T) {
	t.Parallel()

	for _, token := range []string{"phx_canarysecret123", "PHX_CANARYSECRET123", "  phx_canarysecret123  "} {
		cfg := postHogConfig()
		cfg.PostHogProjectToken = token

		handler := apitest.NewHumaHandler(func(api huma.API) {
			serverapi.RegisterRoutes(api, cfg, nil)
		})

		resp := apitest.DoRaw(t, handler, http.MethodGet, "/v1/server", nil)
		raw, err := io.ReadAll(resp.Body)
		require.NoError(t, err)
		require.NoError(t, resp.Body.Close())
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.NotContains(t, string(raw), "canarysecret123")
		require.NotContains(t, string(raw), "CANARYSECRET123")

		var body serverapi.ServerInfoBody
		require.NoError(t, json.Unmarshal(raw, &body))
		require.Empty(t, cmp.Diff(serverapi.ServerInfoBody{
			Service:       "chipin",
			APIVersion:    1,
			SignupMode:    "open",
			AuthProviders: []string{"google"},
			Telemetry: serverapi.TelemetryBody{
				Provider:    "posthog",
				Events:      true,
				Errors:      true,
				ReplayRate:  0.1,
				Environment: "production",
				Release:     "sha123",
			},
		}, body))
	}
}
