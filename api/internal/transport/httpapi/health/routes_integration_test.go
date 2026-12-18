//go:build integration
// +build integration

package health_test

import (
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	healthapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/health"
	"github.com/stretchr/testify/require"
)

func TestHealthRoutes_Integration_Healthz(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	var body healthapi.HealthzBody
	resp := server.RequestJSON(t, nil, http.MethodGet, "/healthz", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(healthapi.HealthzBody{Status: "ok"}, body))
}
