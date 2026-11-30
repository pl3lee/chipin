//go:build integration
// +build integration

package account_test

import (
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	accountrepo "github.com/pl3lee/chipin/api/internal/repository/account"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

type fixture struct {
	pool     *pgxpool.Pool
	queries  *sqlc.Queries
	accounts *accountrepo.AccountRepositoryImpl
	users    *userrepo.UserRepositoryImpl
	now      time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)

	return &fixture{
		pool:     pool,
		queries:  queries,
		accounts: accountrepo.NewAccountRepository(queries, transactor),
		users:    userrepo.NewUserRepository(queries, transactor),
		now:      time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC),
	}
}

func (f *fixture) createPerson(t *testing.T, email string, name string) domainuser.User {
	t.Helper()

	person, err := f.users.ResolveGoogleAccount(t.Context(), domainuser.User{
		ID:            uuid.New(),
		GoogleSubject: "subject-" + email,
		Email:         email,
		Name:          name,
		AvatarURL:     "https://images.example.test/" + name + ".png",
		CreatedAt:     f.now,
		UpdatedAt:     f.now,
	})
	require.NoError(t, err)

	return person
}

// LockAccount runs inside the deletion transaction and has to report a person
// that is not there, otherwise the ErrPersonNotFound branch never runs.
func TestLockAccountReturnsNoRowsForAMissingPerson(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)

	_, err := repository.queries.LockAccount(t.Context(), pgtype.UUID{Bytes: uuid.New(), Valid: true})
	require.ErrorIs(t, err, pgx.ErrNoRows)
}

func TestDeleteAccountReportsAMissingPerson(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)

	_, err := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    uuid.New(),
		DeletedAt: repository.now,
	})
	require.ErrorIs(t, err, domainaccount.ErrPersonNotFound)
}

// A profile update that authenticated before the deletion commits must not put
// a name back on the deleted row.
func TestUpdateUserLeavesADeletedPersonAlone(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	person := repository.createPerson(t, "gone@example.com", "Leaving User")

	_, err := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    person.ID,
		DeletedAt: repository.now,
	})
	require.NoError(t, err)

	updated := person
	updated.Name = "Back Again"
	updated.UpdatedAt = repository.now.Add(time.Minute)

	_, err = repository.users.UpdateUser(t.Context(), updated)
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)

	var name string
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT name FROM users WHERE id = $1::uuid", person.ID).Scan(&name))
	require.Empty(t, cmp.Diff(domainuser.DeletedPersonName, name))
}
