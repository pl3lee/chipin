//go:build integration
// +build integration

package user

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

func newTestRepository(t *testing.T) (*UserRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)

	return NewUserRepository(queries, repositorydb.NewPgxTransactor(pool)), pool
}

func countUsersBy(t *testing.T, pool *pgxpool.Pool, column string, value string) int {
	t.Helper()

	var count int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE "+column+" = $1", value).Scan(&count))

	return count
}

func TestUserRepositoryResolveGoogleAccountCreatesMember(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	candidate := domainuser.User{
		ID:            uuid.MustParse("019f77a3-0001-7000-8000-000000000001"),
		GoogleSubject: "  google-subject  ", Email: "  Person@Example.COM  ",
		Name: "  First Profile  ", AvatarURL: "https://images.example.test/first.png",
		CreatedAt: now, UpdatedAt: now,
	}

	resolved, err := repository.ResolveGoogleAccount(t.Context(), candidate)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainuser.User{
		ID: candidate.ID, GoogleSubject: "google-subject", Email: "person@example.com",
		Name: "First Profile", AvatarURL: candidate.AvatarURL, DefaultCurrency: domainuser.DefaultCurrency,
		CreatedAt: now, UpdatedAt: now,
	}, resolved))
	require.False(t, resolved.IsPlaceholder())
}

func TestUserRepositoryResolveGoogleAccountReusesSubject(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	first := domainuser.User{
		ID:            uuid.MustParse("019f77a3-0001-7000-8000-000000000002"),
		GoogleSubject: "google-subject", Email: "person@example.com",
		Name: "First Profile", CreatedAt: now, UpdatedAt: now,
	}
	created, err := repository.ResolveGoogleAccount(t.Context(), first)
	require.NoError(t, err)

	second := domainuser.User{
		ID:            uuid.MustParse("019f77a3-0001-7000-8000-000000000003"),
		GoogleSubject: "google-subject", Email: "renamed@example.com",
		Name: "Changed Profile", AvatarURL: "https://images.example.test/changed.png",
		CreatedAt: now.Add(time.Hour), UpdatedAt: now.Add(time.Hour),
	}
	resolvedAgain, err := repository.ResolveGoogleAccount(t.Context(), second)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(created, resolvedAgain))
}

func TestUserRepositoryResolveGoogleAccountClaimsPlaceholder(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	creatorID := uuid.MustParse("019f77a3-0002-7000-8000-000000000001")
	placeholderID := uuid.MustParse("019f77a3-0002-7000-8000-000000000002")

	_, err := repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(creatorID),
		GoogleSubject:   pgtypeText("test:creator@example.com"),
		Email:           pgtypeText("creator@example.com"),
		Name:            "Creator",
		DefaultCurrency: "EUR",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)
	_, err = repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(placeholderID),
		Email:           pgtypeText("grandma@example.com"),
		Name:            "Grandma",
		DefaultCurrency: "GBP",
		CreatedByUserID: pgtypeUUID(creatorID),
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	conversionID := uuid.MustParse("019f77a3-0002-7000-8000-000000000004")
	_, err = pool.Exec(t.Context(), `
		INSERT INTO currency_conversions (id, person_low_id, person_high_id, currency, rates_date, legs, created_by_user_id, created_at)
		VALUES ($1, LEAST($2::uuid, $3::uuid), GREATEST($2::uuid, $3::uuid), 'CAD', '2026-07-19', '[]'::jsonb, $4, $5)
	`, conversionID, placeholderID, creatorID, creatorID, now)
	require.NoError(t, err)

	resolved, err := repository.ResolveGoogleAccount(t.Context(), domainuser.User{
		ID:            uuid.MustParse("019f77a3-0002-7000-8000-000000000003"),
		GoogleSubject: "google-grandma",
		Email:         "grandma@example.com",
		Name:          "Margaret Chen",
		AvatarURL:     "https://images.example.test/grandma.png",
		CreatedAt:     now.Add(time.Hour), UpdatedAt: now.Add(time.Hour),
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainuser.User{
		ID:              placeholderID,
		GoogleSubject:   "google-grandma",
		Email:           "grandma@example.com",
		Name:            "Margaret Chen",
		AvatarURL:       "https://images.example.test/grandma.png",
		DefaultCurrency: "GBP",
		CreatedByUserID: creatorID,
		CreatedAt:       now,
		UpdatedAt:       now.Add(time.Hour),
	}, resolved))
	require.Equal(t, 1, countUsersBy(t, pool, "email", "grandma@example.com"))

	var conversionRows int
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT count(*) FROM currency_conversions
		WHERE person_low_id = LEAST($1::uuid, $2::uuid) AND person_high_id = GREATEST($1::uuid, $2::uuid)
	`, placeholderID, creatorID).Scan(&conversionRows))
	require.Equal(t, 1, conversionRows, "the claim keeps the placeholder's id, so its conversion stays")
}

func TestUserRepositoryResolveGoogleAccountDoesNotReuseAMembersEmail(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 30, 0, 0, time.UTC)
	member, err := repository.ResolveGoogleAccount(t.Context(), domainuser.User{
		ID:            uuid.MustParse("019f77a3-0004-7000-8000-000000000001"),
		GoogleSubject: "google-first", Email: "shared@example.com", Name: "First Member",
		CreatedAt: now, UpdatedAt: now,
	})
	require.NoError(t, err)

	impostor, err := repository.ResolveGoogleAccount(t.Context(), domainuser.User{
		ID:            uuid.MustParse("019f77a3-0004-7000-8000-000000000002"),
		GoogleSubject: "google-second", Email: "Shared@Example.com", Name: "Second Member",
		CreatedAt: now.Add(time.Hour), UpdatedAt: now.Add(time.Hour),
	})
	require.NoError(t, err)
	require.NotEqual(t, member.ID, impostor.ID)
	require.Empty(t, cmp.Diff(domainuser.User{
		ID:              uuid.MustParse("019f77a3-0004-7000-8000-000000000002"),
		GoogleSubject:   "google-second",
		Email:           "",
		Name:            "Second Member",
		DefaultCurrency: domainuser.DefaultCurrency,
		CreatedAt:       now.Add(time.Hour),
		UpdatedAt:       now.Add(time.Hour),
	}, impostor))

	reread, err := repository.GetUserByID(t.Context(), domainuser.User{ID: member.ID})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(member, reread))
	require.Equal(t, 1, countUsersBy(t, pool, "email", "shared@example.com"))
}

func TestUserRepositoryResolveGoogleAccountConcurrently(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 13, 0, 0, 0, time.UTC)
	const workers = 12
	type result struct {
		user domainuser.User
		err  error
	}
	start := make(chan struct{})
	results := make(chan result, workers)
	for range workers {
		go func() {
			<-start
			resolved, err := repository.ResolveGoogleAccount(t.Context(), domainuser.User{
				ID: uuid.New(), GoogleSubject: "concurrent-google-subject",
				Email: "concurrent@example.com", Name: "Concurrent User",
				CreatedAt: now, UpdatedAt: now,
			})
			results <- result{user: resolved, err: err}
		}()
	}
	close(start)

	var winningID uuid.UUID
	for range workers {
		resolved := <-results
		require.NoError(t, resolved.err)
		if winningID == uuid.Nil {
			winningID = resolved.user.ID
		}
		require.Equal(t, winningID, resolved.user.ID)
	}

	require.Equal(t, 1, countUsersBy(t, pool, "google_subject", "concurrent-google-subject"))
}

func TestUserRepositoryUpdateUser(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	created, err := repository.ResolveGoogleAccount(t.Context(), domainuser.User{
		ID:            uuid.MustParse("019f77a3-0003-7000-8000-000000000001"),
		GoogleSubject: "google-update", Email: "update@example.com", Name: "Before",
		CreatedAt: now, UpdatedAt: now,
	})
	require.NoError(t, err)

	updated, err := repository.UpdateUser(t.Context(), domainuser.User{
		ID: created.ID, Name: "After", UpdatedAt: now.Add(time.Hour),
	})
	require.NoError(t, err)
	require.Equal(t, "After", updated.Name)
	require.Equal(t, domainuser.DefaultCurrency, updated.DefaultCurrency)

	updated, err = repository.UpdateUser(t.Context(), domainuser.User{
		ID: created.ID, DefaultCurrency: "EUR", UpdatedAt: now.Add(2 * time.Hour),
	})
	require.NoError(t, err)
	require.Equal(t, "After", updated.Name)
	require.Equal(t, "EUR", updated.DefaultCurrency)

	_, err = repository.UpdateUser(t.Context(), domainuser.User{ID: uuid.New(), UpdatedAt: now})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
}

func TestUserRepositoryResolveGoogleAccountPropagatesInfrastructureFailure(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	ctx, cancel := context.WithCancel(t.Context())
	cancel()

	_, err := repository.ResolveGoogleAccount(ctx, domainuser.User{
		ID: uuid.New(), GoogleSubject: "canceled-google-subject",
		Email: "canceled@example.com", Name: "Canceled", CreatedAt: time.Now(), UpdatedAt: time.Now(),
	})
	require.Error(t, err)
}
