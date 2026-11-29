package server_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
)

func TestServerRoutes_Info(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		mode     domainuser.SignupMode
		expected domainuser.SignupMode
	}{
		{name: "open server", mode: domainuser.SignupModeOpen, expected: domainuser.SignupModeOpen},
		{name: "invite-only server", mode: domainuser.SignupModeInvited, expected: domainuser.SignupModeInvited},
		{name: "unset mode is open", mode: "", expected: domainuser.SignupModeOpen},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			handler := apitest.NewHumaHandler(func(api huma.API) {
				serverapi.RegisterRoutes(api, config.Config{SignupMode: test.mode})
			})

			var body serverapi.ServerInfoBody
			resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
			require.Equal(t, http.StatusOK, resp.StatusCode)
			require.Equal(t, "public, max-age=300", resp.Header.Get("Cache-Control"))

			expected := serverapi.ServerInfoBody{
				Service:       "chipin",
				APIVersion:    1,
				SignupMode:    test.expected,
				AuthProviders: []string{"google"},
			}
			require.Empty(t, cmp.Diff(expected, body))
		})
	}
}
