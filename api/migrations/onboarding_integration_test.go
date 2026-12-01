//go:build integration
// +build integration

package migrations_test

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

// The people already using a server must not meet the first-run flow the day it
// ships: the migration marks every person who holds a sign-in identity complete
// and leaves the placeholders, who have never signed in, at the start.
func TestOnboardingMigrationMarksMembersAndLeavesPlaceholders(t *testing.T) {
	ctx := context.Background()

	admin, err := pgx.Connect(ctx, serverDSN(""))
	require.NoError(t, err)
	defer func() { require.NoError(t, admin.Close(ctx)) }()

	database := "migration_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	_, err = admin.Exec(ctx, "CREATE DATABASE "+database)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+database+" WITH (FORCE)")
	})

	conn, err := pgx.Connect(ctx, serverDSN(database))
	require.NoError(t, err)
	defer func() { require.NoError(t, conn.Close(ctx)) }()

	for _, name := range []string{
		"00001_init.sql",
		"00002_currency_conversions.sql",
		"00003_deleted_persons.sql",
		"00004_sign_in_identities.sql",
		"00005_apple_token_revocations.sql",
		"00006_review_sign_in_provider.sql",
	} {
		applyMigration(t, conn, name)
	}

	member := uuid.New()
	placeholder := uuid.New()
	_, err = conn.Exec(ctx, `
		INSERT INTO users (id, email, name) VALUES
		($1, 'member@example.com', 'Member Person'),
		($2, 'grandma@example.com', 'Grandma')
	`, member, placeholder)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `
		INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at)
		VALUES (uuid_generate_v7(), $1, 'google', 'subject-member', 'member@example.com', TRUE, NOW(), NOW())
	`, member)
	require.NoError(t, err)

	applyMigration(t, conn, "00007_onboarding.sql")

	require.NotNil(t, onboardedAtOf(t, conn, member))
	require.Nil(t, onboardedAtOf(t, conn, placeholder))
}

// The column stays for the API image that ran before the migration: an insert
// that does not name it must still work, and read as "not onboarded".
func TestOnboardingMigrationLeavesTheColumnForThePreviousImage(t *testing.T) {
	ctx := context.Background()

	admin, err := pgx.Connect(ctx, serverDSN(""))
	require.NoError(t, err)
	defer func() { require.NoError(t, admin.Close(ctx)) }()

	database := "migration_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	_, err = admin.Exec(ctx, "CREATE DATABASE "+database)
	require.NoError(t, err)
	t.Cleanup(func() {
		_, _ = admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+database+" WITH (FORCE)")
	})

	conn, err := pgx.Connect(ctx, serverDSN(database))
	require.NoError(t, err)
	defer func() { require.NoError(t, conn.Close(ctx)) }()

	for _, name := range []string{
		"00001_init.sql",
		"00002_currency_conversions.sql",
		"00003_deleted_persons.sql",
		"00004_sign_in_identities.sql",
		"00005_apple_token_revocations.sql",
		"00006_review_sign_in_provider.sql",
		"00007_onboarding.sql",
	} {
		applyMigration(t, conn, name)
	}

	// The shape the previous API image inserts with: no onboarded_at column.
	late := uuid.New()
	_, err = conn.Exec(ctx, `
		INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at)
		VALUES ($1, 'late@example.com', 'Late Person', '', 'USD', NOW(), NOW())
	`, late)
	require.NoError(t, err)
	require.Nil(t, onboardedAtOf(t, conn, late))
}

func onboardedAtOf(t *testing.T, conn *pgx.Conn, userID uuid.UUID) *string {
	t.Helper()

	var value *string
	require.NoError(t, conn.QueryRow(t.Context(),
		"SELECT onboarded_at::text FROM users WHERE id = $1", userID,
	).Scan(&value))

	return value
}
