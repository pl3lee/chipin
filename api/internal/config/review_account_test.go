package config

import (
	"testing"

	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

func testReviewHash(t *testing.T) string {
	t.Helper()

	hash, err := bcrypt.GenerateFromPassword([]byte("review-password"), 12)
	require.NoError(t, err)

	return string(hash)
}

func TestLoadLeavesTheReviewAccountOffWhenNeitherSettingIsSet(t *testing.T) {
	t.Setenv("REVIEW_ACCOUNT_EMAIL", "")
	t.Setenv("REVIEW_ACCOUNT_PASSWORD_HASH", "")

	cfg, err := Load()
	require.NoError(t, err)
	require.Empty(t, cfg.ReviewAccountEmail)
	require.Empty(t, cfg.ReviewAccountPasswordHash)
	require.False(t, cfg.ReviewAccountConfigured())
}

func TestLoadReadsTheReviewAccount(t *testing.T) {
	hash := testReviewHash(t)
	t.Setenv("REVIEW_ACCOUNT_EMAIL", "  Review@Example.com ")
	t.Setenv("REVIEW_ACCOUNT_PASSWORD_HASH", " "+hash+" ")

	cfg, err := Load()
	require.NoError(t, err)
	require.Equal(t, "review@example.com", cfg.ReviewAccountEmail)
	require.Equal(t, hash, cfg.ReviewAccountPasswordHash)
	require.True(t, cfg.ReviewAccountConfigured())
}

func TestLoadRefusesAnUnusableReviewAccount(t *testing.T) {
	hash := testReviewHash(t)
	weakHash, err := bcrypt.GenerateFromPassword([]byte("review-password"), 10)
	require.NoError(t, err)

	tests := []struct {
		name  string
		email string
		hash  string
	}{
		{name: "email alone", email: "review@example.com"},
		{name: "hash alone", hash: hash},
		{name: "not an email", email: "review-at-example.com", hash: hash},
		{name: "no domain dot", email: "review@example", hash: hash},
		{name: "not bcrypt", email: "review@example.com", hash: "not-a-bcrypt-hash"},
		{name: "bcrypt below cost 12", email: "review@example.com", hash: string(weakHash)},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Setenv("REVIEW_ACCOUNT_EMAIL", test.email)
			t.Setenv("REVIEW_ACCOUNT_PASSWORD_HASH", test.hash)

			_, loadErr := Load()
			require.Error(t, loadErr)
		})
	}
}
