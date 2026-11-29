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

func TestLoadDefaultsToOpenSignup(t *testing.T) {
	t.Setenv("SIGNUP_MODE", "")
	t.Setenv("SIGNUP_ALLOWED_EMAILS", "")

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, domainuser.SignupModeOpen, cfg.SignupMode)
	require.Empty(t, cfg.SignupAllowedEmails)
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
