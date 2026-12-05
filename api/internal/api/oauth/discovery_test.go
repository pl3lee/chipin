package oauth

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/stretchr/testify/require"
)

// The API sits behind the web proxy, so its request Host is the internal
// service address; discovery must name the origin clients can actually reach.
func TestProtectedResourceMetadataNamesThePublicOrigin(t *testing.T) {
	t.Parallel()

	const publicOrigin = "https://chipin.example.test"

	router := chi.NewRouter()
	registerDiscoveryRoutes(router, NewAgentHandler(nil, publicOrigin, SupportedScopes))

	tests := []struct {
		path     string
		resource string
	}{
		{path: "/.well-known/oauth-protected-resource", resource: publicOrigin},
		{path: "/.well-known/oauth-protected-resource/mcp", resource: publicOrigin + "/mcp"},
	}

	for _, test := range tests {
		t.Run(test.path, func(t *testing.T) {
			t.Parallel()

			request := httptest.NewRequest(http.MethodGet, test.path, nil)
			request.Host = "api:8080"
			recorder := httptest.NewRecorder()

			router.ServeHTTP(recorder, request)

			require.Equal(t, http.StatusOK, recorder.Code)
			var body protectedResourceMetadataBody
			require.NoError(t, json.NewDecoder(recorder.Body).Decode(&body))
			require.Equal(t, test.resource, body.Resource)
			require.Equal(t, []string{publicOrigin}, body.AuthorizationServers)
		})
	}
}
