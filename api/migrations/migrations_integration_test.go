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

// Members used to keep their Google subject on the users row. The migration
// moves every one of them into an identity row, without inventing a
// verification claim Google never recorded, and leaves placeholders and deleted
// people identityless.
func TestSignInIdentitiesMigrationMovesGoogleSubjects(t *testing.T) {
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
	applyMigration(t, conn, "00003_deleted_persons.sql")

	withEmail := uuid.New()
	withoutEmail := uuid.New()
	placeholder := uuid.New()
	deleted := uuid.New()
	_, err = conn.Exec(ctx, "INSERT INTO users (id, email, google_subject, name, created_at, updated_at) VALUES "+
		"($1, 'ada@example.com', 'google-ada', 'Ada', '2026-01-02T03:04:05Z', '2026-02-03T04:05:06Z'), "+
		"($2, NULL, 'google-bob', 'Bob', '2026-01-02T03:04:05Z', '2026-02-03T04:05:06Z'), "+
		"($3, NULL, NULL, 'Grandma', '2026-01-02T03:04:05Z', '2026-02-03T04:05:06Z'), "+
		"($4, NULL, NULL, 'Deleted user', '2026-01-02T03:04:05Z', '2026-02-03T04:05:06Z')",
		withEmail, withoutEmail, placeholder, deleted)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, "UPDATE users SET deleted_at = '2026-03-04T05:06:07Z' WHERE id = $1", deleted)
	require.NoError(t, err)

	applyMigration(t, conn, "00004_sign_in_identities.sql")

	rows, err := conn.Query(ctx, "SELECT id, user_id, provider, subject, email, email_verified, email_authoritative, is_private_email, client_id FROM sign_in_identities ORDER BY subject")
	require.NoError(t, err)
	defer rows.Close()

	type identityRow struct {
		userID        uuid.UUID
		provider      string
		subject       string
		email         *string
		verified      bool
		authoritative bool
		private       bool
		clientID      string
	}
	var identities []identityRow
	for rows.Next() {
		var row identityRow
		var identityID uuid.UUID
		require.NoError(t, rows.Scan(&identityID, &row.userID, &row.provider, &row.subject, &row.email, &row.verified, &row.authoritative, &row.private, &row.clientID))
		require.Equal(t, uuid.Version(7), identityID.Version(), "backfilled identities use time-ordered UUIDs")
		identities = append(identities, row)
	}
	require.NoError(t, rows.Err())
	require.Equal(t, []identityRow{
		{userID: withEmail, provider: "google", subject: "google-ada", email: ptr("ada@example.com")},
		{userID: withoutEmail, provider: "google", subject: "google-bob"},
	}, identities)

	var columnCount int
	require.NoError(t, conn.QueryRow(ctx, "SELECT count(*) FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'google_subject'").Scan(&columnCount))
	require.Zero(t, columnCount)

	applyMigrationDown(t, conn, "00004_sign_in_identities.sql")

	require.Equal(t, map[uuid.UUID]string{
		withEmail:    "google-ada",
		withoutEmail: "google-bob",
		placeholder:  "",
		deleted:      "",
	}, googleSubjects(t, conn))
}

func googleSubjects(t *testing.T, conn *pgx.Conn) map[uuid.UUID]string {
	t.Helper()

	rows, err := conn.Query(t.Context(), "SELECT id, COALESCE(google_subject, '') FROM users")
	require.NoError(t, err)
	defer rows.Close()

	subjects := map[uuid.UUID]string{}
	for rows.Next() {
		var id uuid.UUID
		var subject string
		require.NoError(t, rows.Scan(&id, &subject))
		subjects[id] = subject
	}
	require.NoError(t, rows.Err())

	return subjects
}

func applyMigrationDown(t *testing.T, conn *pgx.Conn, name string) {
	t.Helper()

	script, err := os.ReadFile(name)
	require.NoError(t, err)

	_, after, found := strings.Cut(string(script), "-- +goose Down")
	require.True(t, found, name+" has no down section")

	_, err = conn.Exec(t.Context(), after, pgx.QueryExecModeSimpleProtocol)
	require.NoError(t, err, name)
}

func ptr(value string) *string {
	return &value
}

func TestExpensePaymentCategoryMigrationRewritesLegacyExpenses(t *testing.T) {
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

	userID := uuid.New()
	legacyExpense := uuid.New()
	payment := uuid.New()
	diningExpense := uuid.New()
	_, err = conn.Exec(ctx, "INSERT INTO users (id, email, google_subject, name) VALUES ($1, 'sam@example.com', 'subject-sam', 'Sam Rivera')", userID)
	require.NoError(t, err)
	for _, row := range []struct {
		id       uuid.UUID
		kind     string
		category string
	}{
		{legacyExpense, "expense", "payment"},
		{payment, "payment", "payment"},
		{diningExpense, "expense", "dining"},
	} {
		_, err = conn.Exec(ctx, `
			INSERT INTO expenses (id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
			VALUES ($1, $2, 'Dinner', $3, 'USD', 1000, 'equal', '2026-11-20', $4, $4, now(), now())
		`, row.id, row.kind, row.category, userID)
		require.NoError(t, err)
	}

	applyMigration(t, conn, "00013_expense_payment_category.sql")

	categories := make(map[uuid.UUID]string)
	rows, err := conn.Query(ctx, "SELECT id, category FROM expenses")
	require.NoError(t, err)
	defer rows.Close()
	for rows.Next() {
		var id uuid.UUID
		var category string
		require.NoError(t, rows.Scan(&id, &category))
		categories[id] = category
	}
	require.NoError(t, rows.Err())
	require.Equal(t, map[uuid.UUID]string{
		legacyExpense: "general",
		payment:       "payment",
		diningExpense: "dining",
	}, categories)
}

func TestCommentActivityMigrationBackfillsIDAndClearsDeletedBodies(t *testing.T) {
	ctx := context.Background()

	admin, err := pgx.Connect(ctx, serverDSN(""))
	require.NoError(t, err)

	database := "migration_" + strings.ReplaceAll(uuid.NewString(), "-", "")
	_, err = admin.Exec(ctx, "CREATE DATABASE "+database)
	require.NoError(t, err)
	t.Cleanup(func() {
		if _, dropErr := admin.Exec(context.Background(), "DROP DATABASE IF EXISTS "+database+" WITH (FORCE)"); dropErr != nil {
			t.Errorf("drop migration database: %v", dropErr)
		}
		require.NoError(t, admin.Close(context.Background()))
	})

	conn, err := pgx.Connect(ctx, serverDSN(database))
	require.NoError(t, err)
	defer func() { require.NoError(t, conn.Close(ctx)) }()

	applyMigration(t, conn, "00001_init.sql")
	applyMigration(t, conn, "00012_push_notifications.sql")

	userID := uuid.New()
	expenseID := uuid.New()
	liveComment := uuid.New()
	deletedComment := uuid.New()
	liveActivity := uuid.New()
	deletedActivity := uuid.New()
	_, err = conn.Exec(ctx, "INSERT INTO users (id, email, google_subject, name) VALUES ($1, 'sam@example.com', 'subject-sam', 'Sam Rivera')", userID)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `INSERT INTO expenses (id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at) VALUES ($1, 'expense', 'Dinner', 'dining', 'USD', 1000, 'equal', '2026-11-20', $2, $2, now(), now())`, expenseID, userID)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `INSERT INTO expense_comments (id, expense_id, user_id, body, created_at) VALUES ($1, $2, $3, 'kept', '2026-11-20T10:00:00Z'), ($4, $2, $3, 'secret', '2026-11-20T11:00:00Z')`, liveComment, expenseID, userID, deletedComment)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, "UPDATE expense_comments SET deleted_at = '2026-11-20T12:00:00Z' WHERE id = $1", deletedComment)
	require.NoError(t, err)
	_, err = conn.Exec(ctx, `INSERT INTO activities (id, actor_user_id, kind, expense_id, payload, created_at) VALUES ($1, $2, 'comment_added', $3, jsonb_build_object('comment_body', 'kept'), '2026-11-20T10:00:00Z'), ($4, $2, 'comment_added', $3, jsonb_build_object('comment_body', 'secret'), '2026-11-20T11:00:00Z')`, liveActivity, userID, expenseID, deletedActivity)
	require.NoError(t, err)

	for _, activityID := range []uuid.UUID{liveActivity, deletedActivity} {
		_, err = conn.Exec(ctx, "INSERT INTO activity_recipients (activity_id, user_id, push_state) VALUES ($1, $2, 'pending')", activityID, userID)
		require.NoError(t, err)
	}

	applyMigration(t, conn, "00014_comment_activity_ids.sql")

	require.Equal(t, map[string]string{
		"comment_body": "kept",
		"comment_id":   liveComment.String(),
	}, payloadOf(t, conn, liveActivity))
	require.Equal(t, map[string]string{
		"comment_id": deletedComment.String(),
	}, payloadOf(t, conn, deletedActivity))

	pushStates := make(map[uuid.UUID]string)
	rows, err := conn.Query(ctx, "SELECT activity_id, push_state FROM activity_recipients")
	require.NoError(t, err)
	defer rows.Close()
	for rows.Next() {
		var activityID uuid.UUID
		var state string
		require.NoError(t, rows.Scan(&activityID, &state))
		pushStates[activityID] = state
	}
	require.NoError(t, rows.Err())
	require.Equal(t, map[uuid.UUID]string{liveActivity: "pending", deletedActivity: "skipped"}, pushStates)
}
