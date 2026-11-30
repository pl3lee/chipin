//go:build integration
// +build integration

package server_test

import (
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	serverapi "github.com/pl3lee/chipin/api/internal/api/server"
	"github.com/stretchr/testify/require"
)

func TestServerRoutes_Integration_Info(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)

	var body serverapi.ServerInfoBody
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(serverapi.ServerInfoBody{
		Service:       "chipin",
		APIVersion:    1,
		SignupMode:    "open",
		AuthProviders: []string{"google"},
	}, body))
}

func TestServerRoutes_Integration_InfoAdvertisesAppleWhenConfigured(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t, apitest.WithApple(apitest.AppleOptions{
		BaseURL:     "https://appleid.example.test",
		BundleID:    "app.chipin.mobile",
		KeyID:       "KEY1234567",
		PrivateKey:  "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----",
		RedirectURL: "https://chipin.example.test/api/auth/apple/callback",
		ServicesID:  "app.chipin.web",
		TeamID:      "TEAM123456",
	}))

	var body serverapi.ServerInfoBody
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/server", nil, &body)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(serverapi.ServerInfoBody{
		Service:       "chipin",
		APIVersion:    1,
		SignupMode:    "open",
		AuthProviders: []string{"google", "apple"},
	}, body))
}
