package telemetry

import (
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

func TestRelayOperationIDAndEnumsForClients(t *testing.T) {
	api := humachi.New(chi.NewRouter(), huma.DefaultConfig("ChipIn API", "0.1.0"))
	RegisterRoutes(api, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, sharedapi.NewAuthServiceMock(t), domainanalytics.Noop{})
	operation := api.OpenAPI().Paths["/v1/telemetry"].Post
	require.NotNil(t, operation)
	require.Equal(t, "postV1Telemetry", operation.OperationID)
	schema := api.OpenAPI().Components.Schemas.Map()["ReportBody"]
	require.NotNil(t, schema)

	wantPlatforms := make([]any, 0, len(telemetryPlatforms))
	for _, platform := range telemetryPlatforms {
		wantPlatforms = append(wantPlatforms, platform)
	}
	require.Equal(t, wantPlatforms, schema.Properties["platform"].Enum)

	wantEvents := make([]any, 0, len(operationalEvents)+1+len(clientProductEvents))
	for _, event := range operationalEvents {
		wantEvents = append(wantEvents, event)
	}
	wantEvents = append(wantEvents, "unexpected_error")
	for _, event := range clientProductEvents {
		wantEvents = append(wantEvents, string(event))
	}
	require.Equal(t, wantEvents, schema.Properties["event"].Enum)
}
