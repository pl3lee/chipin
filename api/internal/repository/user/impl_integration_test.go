//go:build integration
// +build integration

package user

import (
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

func newTestRepository(t *testing.T) (*UserRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)

	return NewUserRepository(queries), pool
}

func TestUserRepositoryUpdateUser(t *testing.T) {
	t.Parallel()

	repository, _ := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	personID := uuid.MustParse("019f77a3-0003-7000-8000-000000000001")
	_, err := repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(personID),
		Email:           pgtypeText("update@example.com"),
		Name:            "Before",
		DefaultCurrency: "USD",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	updated, err := repository.UpdateUser(t.Context(), domainuser.User{
		ID: personID, Name: "After", UpdatedAt: now.Add(time.Hour),
	})
	require.NoError(t, err)
	require.Equal(t, "After", updated.Name)
	require.Equal(t, domainuser.DefaultCurrency, updated.DefaultCurrency)

	updated, err = repository.UpdateUser(t.Context(), domainuser.User{
		ID: personID, DefaultCurrency: "EUR", UpdatedAt: now.Add(2 * time.Hour),
	})
	require.NoError(t, err)
	require.Equal(t, "After", updated.Name)
	require.Equal(t, "EUR", updated.DefaultCurrency)

	_, err = repository.UpdateUser(t.Context(), domainuser.User{ID: uuid.New(), UpdatedAt: now})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
}

func TestUserRepositorySetUserAvatarReplacesAndChecksCurrent(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	personID := uuid.MustParse("019f77a3-0003-7000-8000-000000000002")
	const externalURL = "https://images.example.test/provider.png"
	_, err := repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(personID),
		Email:           pgtypeText("avatar@example.com"),
		Name:            "Avatar User",
		AvatarUrl:       externalURL,
		DefaultCurrency: "USD",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	firstID := uuid.MustParse("019f77a3-0003-7000-8000-000000000003")
	firstURL := domainavatar.LocalURL(firstID)
	previous, err := repository.SetUserAvatar(t.Context(), domainuser.AvatarUpdate{
		UserID:    personID,
		AvatarURL: firstURL,
		UpdatedAt: now.Add(time.Minute),
	})
	require.NoError(t, err)
	require.Equal(t, externalURL, previous, "replacing an external provider URL returns it instead of a local file")
	current, err := repository.IsAvatarCurrent(t.Context(), firstURL)
	require.NoError(t, err)
	require.True(t, current)

	secondID := uuid.MustParse("019f77a3-0003-7000-8000-000000000004")
	secondURL := domainavatar.LocalURL(secondID)
	previous, err = repository.SetUserAvatar(t.Context(), domainuser.AvatarUpdate{
		UserID:    personID,
		AvatarURL: secondURL,
		UpdatedAt: now.Add(2 * time.Minute),
	})
	require.NoError(t, err)
	require.Equal(t, firstURL, previous)
	current, err = repository.IsAvatarCurrent(t.Context(), firstURL)
	require.NoError(t, err)
	require.False(t, current)
	current, err = repository.IsAvatarCurrent(t.Context(), secondURL)
	require.NoError(t, err)
	require.True(t, current)

	_, err = pool.Exec(t.Context(), "UPDATE users SET avatar_url = '', deleted_at = $2 WHERE id = $1::uuid", personID, now.Add(time.Hour))
	require.NoError(t, err)
	_, err = repository.SetUserAvatar(t.Context(), domainuser.AvatarUpdate{
		UserID:    personID,
		AvatarURL: firstURL,
		UpdatedAt: now.Add(3 * time.Minute),
	})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
	current, err = repository.IsAvatarCurrent(t.Context(), secondURL)
	require.NoError(t, err)
	require.False(t, current)
}

func TestUserRepositorySetUserAvatarSerializesConcurrentReplacers(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	now := time.Date(2026, 7, 19, 12, 0, 0, 0, time.UTC)
	personID := uuid.MustParse("019f77a3-0003-7000-8000-000000000005")
	_, err := repository.queries.CreateUser(t.Context(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(personID),
		Email:           pgtypeText("avatar-race@example.com"),
		Name:            "Avatar Race User",
		DefaultCurrency: "USD",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	const replacers = 8
	urls := make([]string, replacers)
	for i := range urls {
		urls[i] = domainavatar.LocalURL(uuid.New())
	}

	start := make(chan struct{})
	errs := make(chan error, replacers)
	previous := make(chan string, replacers)
	var wg sync.WaitGroup
	for _, url := range urls {
		wg.Add(1)
		go func(url string) {
			defer wg.Done()
			<-start
			prev, setErr := repository.SetUserAvatar(t.Context(), domainuser.AvatarUpdate{
				UserID:    personID,
				AvatarURL: url,
				UpdatedAt: now,
			})
			if setErr != nil {
				errs <- setErr
				return
			}
			previous <- prev
		}(url)
	}
	close(start)
	wg.Wait()
	close(errs)
	close(previous)
	for setErr := range errs {
		require.NoError(t, setErr)
	}

	seen := make(map[string]int, replacers)
	for prev := range previous {
		seen[prev]++
	}
	require.Len(t, seen, replacers, "each replacement must receive a distinct previous URL")
	for prev, count := range seen {
		require.Equal(t, 1, count, "previous URL %q was returned more than once", prev)
	}

	var finalURL string
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT avatar_url FROM users WHERE id = $1::uuid", personID).Scan(&finalURL))
	require.Contains(t, urls, finalURL)
	require.Zero(t, seen[finalURL], "no concurrent replacement may clean up the current avatar")
	for _, url := range urls {
		if url != finalURL {
			require.Equal(t, 1, seen[url], "replaced URL %q must be returned exactly once", url)
		}
	}
}
