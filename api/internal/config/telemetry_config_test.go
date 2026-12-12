package config

import (
	"testing"

	"github.com/stretchr/testify/require"
)

func setTelemetryEnv(t *testing.T, values map[string]string) {
	t.Helper()
	keys := []string{
		"TELEMETRY_PROVIDER", "TELEMETRY_EVENTS", "TELEMETRY_ERRORS", "TELEMETRY_LOGS",
		"TELEMETRY_REPLAY_RATE", "TELEMETRY_ENVIRONMENT", "TELEMETRY_RELEASE",
		"POSTHOG_PROJECT_TOKEN", "POSTHOG_HOST", "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT",
	}
	for _, key := range keys {
		value, ok := values[key]
		if !ok {
			value = ""
		}
		t.Setenv(key, value)
	}
}

func TestLoadTelemetryDefaultsOffWithoutAToken(t *testing.T) {
	setTelemetryEnv(t, nil)

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "off", cfg.TelemetryProvider)
	require.False(t, cfg.TelemetryEvents)
	require.False(t, cfg.TelemetryErrors)
	require.False(t, cfg.TelemetryLogs)
	require.Zero(t, cfg.TelemetryReplayRate)
	require.Equal(t, "local", cfg.TelemetryEnvironment)
	require.Equal(t, "unknown", cfg.TelemetryRelease)
	require.False(t, cfg.AnalyticsConfigured())
}

func TestLoadTelemetryDefaultsToPostHogWithAToken(t *testing.T) {
	setTelemetryEnv(t, map[string]string{"POSTHOG_PROJECT_TOKEN": "phc_example"})

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "posthog", cfg.TelemetryProvider)
	require.True(t, cfg.TelemetryEvents)
	require.True(t, cfg.TelemetryErrors)
	require.False(t, cfg.TelemetryLogs)
	require.True(t, cfg.AnalyticsConfigured())
}

func TestLoadTelemetryIndependentGatesAndResolvedFields(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":    "posthog",
		"POSTHOG_PROJECT_TOKEN": "phc_example",
		"TELEMETRY_EVENTS":      "false",
		"TELEMETRY_REPLAY_RATE": "0.25",
		"TELEMETRY_ENVIRONMENT": "staging",
		"TELEMETRY_RELEASE":     "abc123",
	})

	cfg, err := Load()
	require.NoError(t, err)
	require.False(t, cfg.TelemetryEvents)
	require.True(t, cfg.TelemetryErrors)
	require.Equal(t, 0.25, cfg.TelemetryReplayRate)
	require.Equal(t, "staging", cfg.TelemetryEnvironment)
	require.Equal(t, "abc123", cfg.TelemetryRelease)
	require.True(t, cfg.AnalyticsConfigured())
}

func TestLoadTelemetryOffForcesEventsAndErrorsOff(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":    "off",
		"POSTHOG_PROJECT_TOKEN": "phc_example",
		"TELEMETRY_EVENTS":      "true",
		"TELEMETRY_ERRORS":      "true",
		"TELEMETRY_REPLAY_RATE": "0.5",
	})

	cfg, err := Load()
	require.NoError(t, err)
	require.False(t, cfg.TelemetryEvents)
	require.False(t, cfg.TelemetryErrors)
	require.Zero(t, cfg.TelemetryReplayRate)
	require.False(t, cfg.AnalyticsConfigured())
}

func TestLoadTelemetryOTLPRequiresTheLogsEndpoint(t *testing.T) {
	setTelemetryEnv(t, map[string]string{"TELEMETRY_PROVIDER": "otlp"})

	_, err := Load()
	require.Error(t, err)
}

func TestLoadTelemetryLogsIndependentOfProvider(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":               "off",
		"TELEMETRY_LOGS":                   "true",
		"OTEL_EXPORTER_OTLP_LOGS_ENDPOINT": "https://collector.example.com/v1/logs",
	})

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "off", cfg.TelemetryProvider)
	require.True(t, cfg.TelemetryLogs)
	require.False(t, cfg.AnalyticsConfigured())
}

func TestLoadTelemetryLogsWithoutEndpointIsAnError(t *testing.T) {
	setTelemetryEnv(t, map[string]string{"TELEMETRY_LOGS": "true"})

	_, err := Load()
	require.Error(t, err)
}

func TestLoadTelemetryReplayRateRange(t *testing.T) {
	for _, raw := range []string{"-0.1", "1.1", "not-a-number"} {
		t.Run(raw, func(t *testing.T) {
			setTelemetryEnv(t, map[string]string{"TELEMETRY_REPLAY_RATE": raw})
			_, err := Load()
			require.Error(t, err)
		})
	}
}

func TestLoadTelemetryRejectsUnknownProviderAndBadBooleans(t *testing.T) {
	setTelemetryEnv(t, map[string]string{"TELEMETRY_PROVIDER": "sentry"})
	_, err := Load()
	require.Error(t, err)

	setTelemetryEnv(t, map[string]string{"TELEMETRY_EVENTS": "perhaps"})
	_, err = Load()
	require.Error(t, err)
}

func TestLoadTelemetryOTLPZeroesReplayRate(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":               "otlp",
		"TELEMETRY_REPLAY_RATE":            "0.5",
		"OTEL_EXPORTER_OTLP_LOGS_ENDPOINT": "https://collector.example.com/v1/logs",
	})

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "otlp", cfg.TelemetryProvider)
	require.True(t, cfg.TelemetryEvents)
	require.True(t, cfg.TelemetryErrors)
	require.Zero(t, cfg.TelemetryReplayRate)
	require.True(t, cfg.AnalyticsConfigured())
}

func TestLoadTelemetryExplicitPostHogRequiresAKey(t *testing.T) {
	setTelemetryEnv(t, map[string]string{"TELEMETRY_PROVIDER": "posthog"})

	_, err := Load()
	require.Error(t, err)
}

func TestLoadTelemetryExplicitPostHogWithOnlyReplayRequiresAKey(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":    "posthog",
		"TELEMETRY_EVENTS":      "false",
		"TELEMETRY_ERRORS":      "false",
		"TELEMETRY_REPLAY_RATE": "0.1",
	})

	_, err := Load()
	require.Error(t, err)
}

func TestLoadTelemetryPostHogHostValidation(t *testing.T) {
	valid := []string{
		"https://us.i.posthog.com",
		"https://posthog.example.com:8443",
		"https://posthog.example.com/ph",
		"http://localhost:8000",
		"http://127.0.0.1:8000",
		"http://[::1]:8000",
	}
	for _, host := range valid {
		t.Run("valid "+host, func(t *testing.T) {
			setTelemetryEnv(t, map[string]string{
				"TELEMETRY_PROVIDER":    "posthog",
				"POSTHOG_PROJECT_TOKEN": "phc_example",
				"POSTHOG_HOST":          host,
			})
			_, err := Load()
			require.NoError(t, err)
		})
	}

	invalid := []string{
		"https://user:secretpass@us.i.posthog.com",
		"https://us.i.posthog.com?token=secretpass",
		"https://us.i.posthog.com#secretpass",
		"http://us.i.posthog.com",
		"us.i.posthog.com",
		"https://us.i.posthog.com /ph",
		"https://exa mple.com",
		"ftp://us.i.posthog.com",
	}
	for _, host := range invalid {
		t.Run("invalid "+host, func(t *testing.T) {
			setTelemetryEnv(t, map[string]string{
				"TELEMETRY_PROVIDER":    "posthog",
				"POSTHOG_PROJECT_TOKEN": "phc_example",
				"POSTHOG_HOST":          host,
			})
			_, err := Load()
			require.Error(t, err)
			require.NotContains(t, err.Error(), "secretpass")
			require.NotContains(t, err.Error(), host)
		})
	}
}

func TestLoadTelemetryUnsafePostHogHostIgnoredWhenInactive(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":               "otlp",
		"POSTHOG_PROJECT_TOKEN":            "phc_example",
		"POSTHOG_HOST":                     "https://user:secretpass@us.i.posthog.com",
		"OTEL_EXPORTER_OTLP_LOGS_ENDPOINT": "https://collector.example.com/v1/logs",
	})

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "otlp", cfg.TelemetryProvider)
}

func TestLoadTelemetryOTLPEndpointValidation(t *testing.T) {
	invalid := []string{
		"https://user:secretpass@collector.example.com/v1/logs",
		"https://collector.example.com/v1/logs#secretpass",
		"/v1/logs",
		"collector.example.com/v1/logs",
		"ftp://collector.example.com/v1/logs",
		"https://collector.example.com/v1 logs",
	}
	for _, endpoint := range invalid {
		t.Run("invalid "+endpoint, func(t *testing.T) {
			setTelemetryEnv(t, map[string]string{
				"TELEMETRY_PROVIDER":               "otlp",
				"OTEL_EXPORTER_OTLP_LOGS_ENDPOINT": endpoint,
			})
			_, err := Load()
			require.Error(t, err)
			require.NotContains(t, err.Error(), "secretpass")
			require.NotContains(t, err.Error(), endpoint)
		})
	}

	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_LOGS":                   "true",
		"OTEL_EXPORTER_OTLP_LOGS_ENDPOINT": "https://user:secretpass@collector.example.com/v1/logs",
	})
	_, err := Load()
	require.Error(t, err)
	require.NotContains(t, err.Error(), "secretpass")
}

func TestLoadRejectsPersonalPostHogKeysWithoutEchoingThem(t *testing.T) {
	canary := "phx_canarysecret123"
	variants := []string{
		canary,
		"PHX_CANARYSECRET123",
		"  " + canary + "  ",
		"phx_ canarysecret123",
	}
	for _, token := range variants {
		t.Run(token, func(t *testing.T) {
			setTelemetryEnv(t, map[string]string{"POSTHOG_PROJECT_TOKEN": token})
			_, err := Load()
			require.Error(t, err)
			require.NotContains(t, err.Error(), "canarysecret123")
			require.NotContains(t, err.Error(), "CANARYSECRET123")
		})
	}
}

func TestLoadRejectsPersonalPostHogKeyEvenWhenProviderOff(t *testing.T) {
	setTelemetryEnv(t, map[string]string{
		"TELEMETRY_PROVIDER":    "off",
		"POSTHOG_PROJECT_TOKEN": "phx_canarysecret123",
	})

	_, err := Load()
	require.Error(t, err)
	require.NotContains(t, err.Error(), "canarysecret123")
}

func TestLoadPreservesAlternativeProviderPublicProjectKeys(t *testing.T) {
	for _, token := range []string{"phc_example", "proj-public-key-123", "selfhosted-ingest-key"} {
		t.Run(token, func(t *testing.T) {
			setTelemetryEnv(t, map[string]string{"POSTHOG_PROJECT_TOKEN": token})
			cfg, err := Load()
			require.NoError(t, err)
			require.Equal(t, "posthog", cfg.TelemetryProvider)
		})
	}
}
