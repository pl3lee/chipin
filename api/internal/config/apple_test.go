package config

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/x509"
	"encoding/pem"
	"strings"
	"testing"

	applegateway "github.com/pl3lee/chipin/api/internal/gateway/apple"
	"github.com/stretchr/testify/require"
)

func TestAppleSignInConfiguredRequiresEverySetting(t *testing.T) {
	t.Parallel()

	complete := Config{
		AppleKeyID:       "KEY1234567",
		ApplePrivateKey:  "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----",
		AppleRedirectURL: "https://chipin.example.com/api/auth/apple/callback",
		AppleServicesID:  "app.chipin.web",
		AppleTeamID:      "TEAM123456",
	}
	require.True(t, complete.AppleSignInConfigured())

	tests := []struct {
		name   string
		mutate func(*Config)
	}{
		{name: "no private key", mutate: func(cfg *Config) { cfg.ApplePrivateKey = "  " }},
		{name: "no key id", mutate: func(cfg *Config) { cfg.AppleKeyID = "" }},
		{name: "no team id", mutate: func(cfg *Config) { cfg.AppleTeamID = "" }},
		{name: "no services id", mutate: func(cfg *Config) { cfg.AppleServicesID = "" }},
		{name: "no return url", mutate: func(cfg *Config) { cfg.AppleRedirectURL = "" }},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			partial := complete
			test.mutate(&partial)
			require.False(t, partial.AppleSignInConfigured())
		})
	}
}

// Compose cannot carry a multi-line value in an env_file, so production sets
// the .p8 key on one line. This proves the spelling the deployment documents is
// one the Apple gateway can parse.
func TestLoadReadsTheApplePrivateKeyFromOneLine(t *testing.T) {
	key, err := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	require.NoError(t, err)
	encoded, err := x509.MarshalPKCS8PrivateKey(key)
	require.NoError(t, err)
	pemText := string(pem.EncodeToMemory(&pem.Block{Type: "PRIVATE KEY", Bytes: encoded}))

	t.Setenv("APPLE_PRIVATE_KEY", strings.ReplaceAll(pemText, "\n", `\n`))

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, pemText, cfg.ApplePrivateKey)

	client := applegateway.NewClient(applegateway.Config{
		BundleID:      "app.chipin.mobile",
		KeyID:         "KEY1234567",
		PrivateKeyPEM: cfg.ApplePrivateKey,
		RedirectURL:   "https://chipin.example.com/api/auth/apple/callback",
		ServicesID:    "app.chipin.web",
		TeamID:        "TEAM123456",
	})
	require.True(t, client.Configured())
}

func TestLoadKeepsAnApplePrivateKeyWithRealNewlines(t *testing.T) {
	t.Setenv("APPLE_PRIVATE_KEY", "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----\n")

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "-----BEGIN PRIVATE KEY-----\nkey\n-----END PRIVATE KEY-----\n", cfg.ApplePrivateKey)
}
