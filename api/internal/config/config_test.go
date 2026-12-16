package config

import (
	"os"
	"testing"

	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
)

func TestMain(m *testing.M) {
	_ = os.Setenv("GOOGLE_CLIENT_ID", "test-google-client")
	_ = os.Setenv("GOOGLE_CLIENT_SECRET", "test-google-secret")
	os.Exit(m.Run())
}

func TestLoadSignupSettings(t *testing.T) {
	t.Setenv("SIGNUP_MODE", "invited")
	t.Setenv("SIGNUP_ALLOWED_EMAILS", " Someone@Example.com , @home.example.com ")

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, domainuser.SignupModeInvited, cfg.SignupMode)
	require.Equal(t, domainuser.SignupAllowlist{"someone@example.com", "@home.example.com"}, cfg.SignupAllowedEmails)
}

func TestLoadGoogleAndProviderConfiguration(t *testing.T) {
	tests := []struct {
		name, id, secret, smtp, wantErr string
		bypass                          string
	}{
		{name: "client id only", id: "id", wantErr: "GOOGLE_CLIENT_SECRET is required"},
		{name: "client secret only", secret: "secret", wantErr: "GOOGLE_CLIENT_ID is required"},
		{name: "no provider", wantErr: "no sign-in method: set Google, Apple or SMTP settings"},
		{name: "bypass with no provider", bypass: "true"},
		{name: "smtp only", smtp: "smtp.example.com"},
		{name: "google only", id: "id", secret: "secret"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("GOOGLE_CLIENT_ID", test.id)
			t.Setenv("GOOGLE_CLIENT_SECRET", test.secret)
			t.Setenv("SMTP_HOST", test.smtp)
			t.Setenv("LOCAL_AUTH_BYPASS", test.bypass)
			if test.smtp != "" {
				t.Setenv("EMAIL_FROM", "noreply@example.com")
			}
			_, err := Load()
			if test.wantErr != "" {
				require.ErrorContains(t, err, test.wantErr)
			} else {
				require.NoError(t, err)
			}
		})
	}
}

func TestLoadReportWebhookURL(t *testing.T) {
	t.Setenv("REPORT_WEBHOOK_URL", "https://reports.example.test/hook")
	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "https://reports.example.test/hook", cfg.ReportWebhookURL)
	t.Setenv("REPORT_WEBHOOK_URL", "ftp://reports.example.test/hook")
	_, err = Load()
	require.Error(t, err)
}

func TestLoadDefaultsToOpenSignup(t *testing.T) {
	t.Setenv("SIGNUP_MODE", "")
	t.Setenv("SIGNUP_ALLOWED_EMAILS", "")

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, domainuser.SignupModeOpen, cfg.SignupMode)
	require.Empty(t, cfg.SignupAllowedEmails)
}

func TestLoadDefaultsTheFXFallbackSources(t *testing.T) {
	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, []string{
		"https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies",
		"https://latest.currency-api.pages.dev/v1/currencies",
	}, cfg.FXFallbackBaseURLs)
}

func TestLoadDisablesTheFXFallbackWhenTheSettingIsEmpty(t *testing.T) {
	t.Setenv("FX_FALLBACK_BASE_URL", "")

	cfg, err := Load()
	require.NoError(t, err)
	require.Empty(t, cfg.FXFallbackBaseURLs)
}

func TestLoadRejectsAnInvalidFXFallbackURL(t *testing.T) {
	t.Setenv("FX_FALLBACK_BASE_URL", "https://cdn.example.com/v1/currencies,not-a-url")

	_, err := Load()
	require.Error(t, err)
}

func TestLoadRejectsInvalidSignupSettings(t *testing.T) {
	t.Setenv("SIGNUP_MODE", "closed")
	t.Setenv("SIGNUP_ALLOWED_EMAILS", "")

	_, err := Load()
	require.ErrorIs(t, err, domainuser.ErrInvalidSignupMode)

	t.Setenv("SIGNUP_MODE", "invited")
	t.Setenv("SIGNUP_ALLOWED_EMAILS", "not-an-email")

	_, err = Load()
	require.ErrorIs(t, err, domainuser.ErrInvalidSignupAllowed)
}
