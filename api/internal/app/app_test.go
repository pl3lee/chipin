package app

import (
	"context"
	"testing"

	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	posthoggateway "github.com/pl3lee/chipin/api/internal/gateway/posthog"
	"github.com/stretchr/testify/require"
)

func TestPosthogRecorderConstructsOnlyForActivePosthog(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		cfg  config.Config
		want bool
	}{
		{name: "provider off", cfg: config.Config{TelemetryProvider: "off", TelemetryEvents: true, TelemetryErrors: true, PostHogProjectToken: "phc_example"}, want: false},
		{name: "posthog both gates off", cfg: config.Config{TelemetryProvider: "posthog", PostHogProjectToken: "phc_example"}, want: false},
		{name: "otlp provider", cfg: config.Config{TelemetryProvider: "otlp", TelemetryEvents: true, TelemetryErrors: true, PostHogProjectToken: "phc_example"}, want: false},
		{name: "posthog events on", cfg: config.Config{TelemetryProvider: "posthog", TelemetryEvents: true, PostHogProjectToken: "phc_example", PostHogHost: "https://us.i.posthog.com"}, want: true},
		{name: "posthog errors on", cfg: config.Config{TelemetryProvider: "posthog", TelemetryErrors: true, PostHogProjectToken: "phc_example", PostHogHost: "https://us.i.posthog.com"}, want: true},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			recorder := posthogRecorder(tt.cfg)
			t.Cleanup(func() { _ = recorder.Close(context.Background()) })

			if tt.want {
				require.IsType(t, &posthoggateway.Client{}, recorder)
			} else {
				require.IsType(t, domainanalytics.Noop{}, recorder)
			}
		})
	}
}
