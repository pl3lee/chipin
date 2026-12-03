package posthog_test

import (
	"context"
	"testing"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	posthoggateway "github.com/pl3lee/chipin/api/internal/gateway/posthog"
	"github.com/stretchr/testify/require"
)

func TestNewWithoutAProjectTokenIsTheNoopRecorder(t *testing.T) {
	t.Parallel()

	recorder := posthoggateway.New(posthoggateway.Config{Host: "https://us.i.posthog.com"})

	require.IsType(t, domainanalytics.Noop{}, recorder)
	recorder.SignedUp(context.Background(), "019d37b7-0001-7aaa-8aaa-000000000001", domainanalytics.SignedUpProperties{Provider: "google"})
	require.NoError(t, recorder.Close(context.Background()))
}

func TestNewWithAProjectTokenSendsToPostHog(t *testing.T) {
	t.Parallel()

	recorder := posthoggateway.New(posthoggateway.Config{ProjectToken: "phc_example", Host: "https://us.i.posthog.com"})
	t.Cleanup(func() { _ = recorder.Close(context.Background()) })

	require.IsType(t, &posthoggateway.Client{}, recorder)
}
