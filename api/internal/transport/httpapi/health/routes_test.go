package health_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	healthapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/health"
	"github.com/stretchr/testify/require"
)

func TestHealthRoutes_Healthz(t *testing.T) {
	t.Parallel()

	handler := apitest.NewHumaHandler(func(api huma.API) {
		healthapi.RegisterRoutes(api)
	})

	var body healthapi.HealthzBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/healthz", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(healthapi.HealthzBody{Status: "ok"}, body))
}
