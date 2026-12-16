package config

import (
	"testing"

	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
)

func TestLoadSignupSettings(t *testing.T) {
	t.Setenv("SIGNUP_MODE", "invited")
	t.Setenv("SIGNUP_ALLOWED_EMAILS", " Someone@Example.com , @home.example.com ")

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, domainuser.SignupModeInvited, cfg.SignupMode)
	require.Equal(t, domainuser.SignupAllowlist{"someone@example.com", "@home.example.com"}, cfg.SignupAllowedEmails)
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
