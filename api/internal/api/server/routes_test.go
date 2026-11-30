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

func TestServerRoutes_InfoAdvertisesAppleOnlyWithAppleCredentials(t *testing.T) {
	t.Parallel()

	appleCredentials := config.Config{
		AppleKeyID:       "KEY1234567",
		ApplePrivateKey:  "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----",
		AppleRedirectURL: "https://chipin.example.com/api/auth/apple/callback",
		AppleServicesID:  "app.chipin.web",
		AppleTeamID:      "TEAM123456",
	}

	tests := []struct {
		name     string
		cfg      config.Config
		expected []string
	}{
		{name: "no apple settings", cfg: config.Config{}, expected: []string{"google"}},
		{name: "apple credentials", cfg: appleCredentials, expected: []string{"google", "apple"}},
		{name: "apple settings without the return url", cfg: config.Config{
			AppleKeyID: appleCredentials.AppleKeyID, ApplePrivateKey: appleCredentials.ApplePrivateKey,
			AppleServicesID: appleCredentials.AppleServicesID, AppleTeamID: appleCredentials.AppleTeamID,
		}, expected: []string{"google"}},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			handler := apitest.NewHumaHandler(func(api huma.API) {
				serverapi.RegisterRoutes(api, test.cfg)
			})

			var body serverapi.ServerInfoBody
			resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
			require.Equal(t, http.StatusOK, resp.StatusCode)
			require.Empty(t, cmp.Diff(serverapi.ServerInfoBody{
				Service:       "chipin",
				APIVersion:    1,
				SignupMode:    domainuser.SignupModeOpen,
				AuthProviders: test.expected,
			}, body))
		})
	}
}
