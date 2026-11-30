//go:build integration
// +build integration

package migrations_test

import (
	"context"
	"fmt"
	"os"
	"strings"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/stretchr/testify/require"
)

// A claim made before the subject reassignment left its activities pointing at
// the placeholder row it deleted, and kept a copy of the name. The migration has
// to point those rows at the claimer and drop every copied name.
func TestDeletedPersonsMigrationMovesClaimedPlaceholdersToTheClaimer(t *testing.T) {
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

	applyMigration(t, conn, "00001_init.sql")
	applyMigration(t, conn, "00002_currency_conversions.sql")

	claimer := uuid.New()
	other := uuid.New()
	placeholder := uuid.New() // the row a claim merged away: never in users
	_, err = conn.Exec(ctx, `
		INSERT INTO users (id, email, google_subject, name) VALUES
		($1, 'sam@example.com', 'subject-sam', 'Sam Rivera'),
		($2, 'other@example.com', 'subject-other', 'Other Person')
	`, claimer, other)
	require.NoError(t, err)

	claimed := uuid.New()
	orphan := uuid.New()
	added := uuid.New()
	_, err = conn.Exec(ctx, `
		INSERT INTO activities (id, actor_user_id, kind, payload) VALUES
		($1, $2, 'placeholder_claimed', jsonb_build_object('subject_person_id', $4::text, 'subject_person_name', 'Sam Rivera')),
		($3, NULL, 'placeholder_claimed', jsonb_build_object('subject_person_id', $4::text, 'subject_person_name', 'Sam Rivera')),
		($5, $2, 'member_added', jsonb_build_object('subject_person_id', $6::text, 'subject_person_name', 'Other Person'))
	`, claimed, claimer, orphan, placeholder, added, other)
	require.NoError(t, err)

	applyMigration(t, conn, "00003_deleted_persons.sql")

	require.Equal(t, map[string]string{
		"subject_person_id": claimer.String(),
	}, payloadOf(t, conn, claimed))
	require.Equal(t, map[string]string{
		"subject_person_id": placeholder.String(),
	}, payloadOf(t, conn, orphan))
	require.Equal(t, map[string]string{
		"subject_person_id": other.String(),
	}, payloadOf(t, conn, added))
}

// payloadOf returns the payload as text pairs, so a missing key and an empty one
// both show up.
func payloadOf(t *testing.T, conn *pgx.Conn, activityID uuid.UUID) map[string]string {
	t.Helper()

	var payload map[string]string
	require.NoError(t, conn.QueryRow(t.Context(),
		"SELECT payload::text::jsonb FROM activities WHERE id = $1", activityID,
	).Scan(&payload))

	return payload
}

func applyMigration(t *testing.T, conn *pgx.Conn, name string) {
	t.Helper()

	script, err := os.ReadFile(name)
	require.NoError(t, err)

	_, after, found := strings.Cut(string(script), "-- +goose Up")
	require.True(t, found, name+" has no up section")
	up, _, _ := strings.Cut(after, "-- +goose Down")

	_, err = conn.Exec(t.Context(), up, pgx.QueryExecModeSimpleProtocol)
	require.NoError(t, err, name)
}

func serverDSN(database string) string {
	return fmt.Sprintf(
		"postgres://%s:%s@%s:%s/%s?%s",
		envOr("TEST_POSTGRES_USER", "chipin"),
		envOr("TEST_POSTGRES_PASSWORD", "chipin"),
		envOr("TEST_POSTGRES_HOST", "localhost"),
		envOr("TEST_POSTGRES_PORT", "55432"),
		envOrDefault(database, "TEST_POSTGRES_DATABASE", "chipin"),
		envOr("TEST_POSTGRES_OPTIONS", "sslmode=disable"),
	)
}

func envOr(key string, fallback string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}

	return fallback
}

func envOrDefault(value string, key string, fallback string) string {
	if value != "" {
		return value
	}

	return envOr(key, fallback)
}
