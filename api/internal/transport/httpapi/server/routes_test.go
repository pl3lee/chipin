package server_test

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/config"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	serverapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/server"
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
				serverapi.RegisterRoutes(api, config.Config{SignupMode: test.mode, GoogleClientID: "id", GoogleClientSecret: "secret"}, nil)
			})

			var body serverapi.ServerInfoBody
			resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/server", nil, &body)
			require.Equal(t, http.StatusOK, resp.StatusCode)
			require.Equal(t, "no-store", resp.Header.Get("Cache-Control"))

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

func TestServerRoutes_AuthProviders(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		cfg      config.Config
		appleOn  bool
		expected []string
	}{
		{name: "google apple email", cfg: config.Config{GoogleClientID: "id", GoogleClientSecret: "secret", SMTPHost: "smtp"}, appleOn: true, expected: []string{"google", "apple", "email"}},
		{name: "email only", cfg: config.Config{SMTPHost: "smtp"}, expected: []string{"email"}},
		{name: "apple only", appleOn: true, expected: []string{"apple"}},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			var apple serverapi.AppleSignIn
			if test.appleOn {
				gateway := serverapi.NewAppleSignInMock(t)
				gateway.EXPECT().Configured().Return(true)
				apple = gateway
			}

			handler := apitest.NewHumaHandler(func(api huma.API) {
				serverapi.RegisterRoutes(api, test.cfg, apple)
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

// The provider list follows the gateway that runs the flow, not the strings the
// server was configured with: a bad key or a missing bundle ID hides the Apple
// button instead of offering a sign-in that cannot finish.
func TestServerRoutes_InfoHidesAppleWhenTheGatewayCannotSignIn(t *testing.T) {
	t.Parallel()

	usable := config.Config{
		AppleBundleID:    "app.chipin.mobile",
		AppleKeyID:       "KEY1234567",
		ApplePrivateKey:  testApplePrivateKey(t),
		AppleRedirectURL: "https://chipin.example.com/api/auth/apple/callback",
		AppleServicesID:  "app.chipin.web",
		AppleTeamID:      "TEAM123456",
	}
	unparsableKey := usable
	unparsableKey.ApplePrivateKey = "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----"
	noBundleID := usable
	noBundleID.AppleBundleID = ""

	tests := []struct {
		name     string
		cfg      config.Config
		expected []string
	}{
		{name: "usable credentials", cfg: withGoogle(usable), expected: []string{"google", "apple"}},
		{name: "key that does not parse", cfg: withGoogle(unparsableKey), expected: []string{"google"}},
		{name: "no bundle id", cfg: withGoogle(noBundleID), expected: []string{"google"}},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			handler := apitest.NewHumaHandler(func(api huma.API) {
				serverapi.RegisterRoutes(api, test.cfg, appleGateway(test.cfg))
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

// appleGateway builds the gateway the way the server's composition root does, so
// the test reads the same Configured() the provider list does.
func appleGateway(cfg config.Config) *applegateway.Client {
	return applegateway.NewClient(applegateway.Config{
		BaseURL:       cfg.AppleBaseURL,
		BundleID:      cfg.AppleBundleID,
		KeyID:         cfg.AppleKeyID,
		PrivateKeyPEM: cfg.ApplePrivateKey,
		RedirectURL:   cfg.AppleRedirectURL,
		ServicesID:    cfg.AppleServicesID,
		TeamID:        cfg.AppleTeamID,
	})
}

func withGoogle(cfg config.Config) config.Config {
	cfg.GoogleClientID, cfg.GoogleClientSecret = "id", "secret"
	return cfg
}

func testApplePrivateKey(t *testing.T) string {
	t.Helper()

	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	require.NoError(t, err)
	encoded, err := x509.MarshalPKCS8PrivateKey(key)
	require.NoError(t, err)

	return string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: encoded}))
}
