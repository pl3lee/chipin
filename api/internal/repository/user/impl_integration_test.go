//go:build integration
// +build integration

package user

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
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
