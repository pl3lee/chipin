package config

import (
	"testing"

	"github.com/joho/godotenv"
	"github.com/stretchr/testify/require"
)

func TestLoadReviewAccount(t *testing.T) {
	tests := []struct {
		name, email, code string
		wantErr           string
		wantConfigured    bool
	}{
		{name: "off"},
		{name: "valid", email: " Review@Example.com ", code: "012345", wantConfigured: true},
		{name: "email alone", email: "review@example.com", wantErr: "REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_CODE must be set together"},
		{name: "code alone", code: "123456", wantErr: "REVIEW_ACCOUNT_EMAIL and REVIEW_ACCOUNT_CODE must be set together"},
		{name: "bad address", email: "review-at-example.com", code: "123456", wantErr: "REVIEW_ACCOUNT_EMAIL must be an email address"},
		{name: "short code", email: "review@example.com", code: "12345", wantErr: "REVIEW_ACCOUNT_CODE must be six digits"},
		{name: "unicode digit", email: "review@example.com", code: "１２３４５６", wantErr: "REVIEW_ACCOUNT_CODE must be six digits"},
		{name: "no smtp", email: "review@example.com", code: "123456", wantErr: "REVIEW_ACCOUNT_EMAIL needs email sign-in: set SMTP_HOST"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("REVIEW_ACCOUNT_EMAIL", test.email)
			t.Setenv("REVIEW_ACCOUNT_CODE", test.code)
			t.Setenv("SMTP_HOST", "")
			t.Setenv("EMAIL_FROM", "")
			if test.wantConfigured {
				t.Setenv("SMTP_HOST", "smtp.example.com")
				t.Setenv("EMAIL_FROM", "noreply@example.com")
			}
			cfg, err := Load()
			if test.wantErr != "" {
				require.ErrorContains(t, err, test.wantErr)
				return
			}
			require.NoError(t, err)
			require.Equal(t, test.wantConfigured, cfg.ReviewAccountConfigured())
			if test.wantConfigured {
				require.Equal(t, "review@example.com", cfg.ReviewAccountEmail)
				require.Equal(t, "012345", cfg.ReviewAccountCode)
			}
		})
	}
}

func TestDeployExamplesLoadTheReviewAccountOff(t *testing.T) {
	for _, path := range []string{
		"../../../deploy/.env.api.example",
		"../../../deploy/production/.env.api.example",
	} {
		t.Run(path, func(t *testing.T) {
			values, err := godotenv.Read(path)
			require.NoError(t, err)
			require.Empty(t, values["REVIEW_ACCOUNT_EMAIL"])
			require.Empty(t, values["REVIEW_ACCOUNT_CODE"])
		})
	}
}
