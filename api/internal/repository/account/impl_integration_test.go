//go:build integration
// +build integration

package account_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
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

// A member adding an expense takes a key-share lock on the group row first (the
// expense's foreign key), then one on the payer's row. The deletion takes the
// person's row and then the group. A full FOR UPDATE on the person closes the
// cycle, and Postgres kills one side with 40P01.
func TestDeleteAccountDoesNotDeadlockWithAnExpenseAdd(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	leaving := repository.createPerson(t, "leaving@example.com", "Leaving User")
	member := repository.createPerson(t, "member@example.com", "Member User")
	groupID := uuid.New()
	expenseID := uuid.New()

	insertGroup(t, repository.pool, groupID, leaving.ID, member.ID)

	ctx := context.Background()
	deletion, err := repository.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = deletion.Rollback(ctx) }()
	add, err := repository.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = add.Rollback(ctx) }()

	// The add holds the group row before it needs anything of the person.
	_, err = add.Exec(ctx, `
		INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'expense', 'Groceries', 'groceries', 'USD', 2000, 'equal', $3, $4, $4, now(), now())
	`, expenseID, groupID, repository.now, member.ID)
	require.NoError(t, err)

	locked := make(chan error, 1)
	go func() {
		_, lockErr := sqlc.New(deletion).LockAccount(ctx, pgtype.UUID{Bytes: leaving.ID, Valid: true})
		locked <- lockErr
	}()
	require.NoError(t, <-locked)

	grouped := make(chan error, 1)
	go func() {
		_, lockErr := sqlc.New(deletion).LockMemberGroups(ctx, pgtype.UUID{Bytes: leaving.ID, Valid: true})
		grouped <- lockErr
	}()
	waitForLockWait(t, repository.pool)

	// The add now needs the person's row; with the deletion holding it for
	// update, the two sides wait on each other.
	_, err = add.Exec(ctx, `
		INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, 2000)
	`, expenseID, leaving.ID)
	require.NoError(t, err, "the payer insert deadlocked with the deletion")

	require.NoError(t, add.Commit(ctx))
	require.NoError(t, <-grouped)

	// The late full-row lock has to be reachable too: it only waits for key-share
	// holders, and those take the group first.
	_, err = sqlc.New(deletion).MarkPersonDeleted(ctx, sqlc.MarkPersonDeletedParams{
		ID:              pgtype.UUID{Bytes: leaving.ID, Valid: true},
		Name:            domainuser.DeletedPersonName,
		DefaultCurrency: domainuser.DefaultCurrency,
		DeletedAt:       pgtypeTimestamptz(repository.now),
	})
	require.NoError(t, err)
	require.NoError(t, deletion.Commit(ctx))
}

// A second deletion of the same person waits for the first, whatever row lock
// the first took.
func TestLockAccountBlocksASecondDelete(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	person := repository.createPerson(t, "twice@example.com", "Twice User")
	ctx := context.Background()

	first, err := repository.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = first.Rollback(ctx) }()
	_, err = sqlc.New(first).LockAccount(ctx, pgtype.UUID{Bytes: person.ID, Valid: true})
	require.NoError(t, err)

	second, err := repository.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = second.Rollback(ctx) }()
	_, err = second.Exec(ctx, "SET LOCAL lock_timeout = '300ms'")
	require.NoError(t, err)

	_, err = sqlc.New(second).LockAccount(ctx, pgtype.UUID{Bytes: person.ID, Valid: true})
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr, "the second delete did not wait for the first")
	require.Equal(t, "55P03", pgErr.Code)
}

// The lock covers the groups the deletion may delete, and ListPrivateGroupIDs
// considers a group the person left, so the removed membership counts too.
func TestLockMemberGroupsLocksAGroupThePersonLeft(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	person := repository.createPerson(t, "left@example.com", "Left User")
	groupID := uuid.New()
	insertGroup(t, repository.pool, groupID, person.ID)
	_, err := repository.pool.Exec(t.Context(), "UPDATE group_members SET removed_at = now() WHERE group_id = $1 AND user_id = $2", groupID, person.ID)
	require.NoError(t, err)

	tx, err := repository.pool.Begin(t.Context())
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()

	locked, err := sqlc.New(tx).LockMemberGroups(t.Context(), pgtype.UUID{Bytes: person.ID, Valid: true})
	require.NoError(t, err)
	require.Len(t, locked, 1)
	require.Equal(t, groupID, uuidFromPG(locked[0]))
}

func insertGroup(t *testing.T, pool *pgxpool.Pool, groupID uuid.UUID, memberIDs ...uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at)
		VALUES ($1, 'Shared flat', 'home', 'USD', $2, $3, now(), now())
	`, groupID, "invite-"+groupID.String(), memberIDs[0])
	require.NoError(t, err)

	for _, memberID := range memberIDs {
		_, err = pool.Exec(t.Context(), "INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, now())", groupID, memberID)
		require.NoError(t, err)
	}
}

func waitForLockWait(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(), `
			SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'
		`).Scan(&waiting))
		if waiting > 0 {
			return
		}

		time.Sleep(10 * time.Millisecond)
	}

	t.Fatal("the deletion never waited for the group lock")
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func uuidFromPG(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}

// The recurring runner locks the schedule row and then inserts its instance into
// the group. The deletion has to take those locks in the same order: deleting
// the schedule after the group locks closes a cycle with the runner.
func TestDeleteAccountDoesNotDeadlockWithARecurringRun(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	leaving := repository.createPerson(t, "recurring@example.com", "Leaving User")
	member := repository.createPerson(t, "runner@example.com", "Member User")
	groupID := uuid.New()
	templateID := uuid.New()
	scheduleID := uuid.New()
	instanceID := uuid.New()
	insertGroup(t, repository.pool, groupID, leaving.ID, member.ID)

	ctx := context.Background()
	_, err := repository.pool.Exec(ctx, `
		INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'expense', 'Rent', 'rent', 'USD', 2000, 'equal', $3, $4, $4, now(), now())
	`, templateID, groupID, repository.now, leaving.ID)
	require.NoError(t, err)
	_, err = repository.pool.Exec(ctx, `
		INSERT INTO recurring_schedules (id, template_expense_id, frequency, next_date, created_by_user_id, created_at)
		VALUES ($1, $2, 'monthly', $3, $4, now())
	`, scheduleID, templateID, repository.now, leaving.ID)
	require.NoError(t, err)

	// The runner claims the schedule before it writes anything.
	run, err := repository.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = run.Rollback(ctx) }()
	_, err = run.Exec(ctx, "SELECT id FROM recurring_schedules WHERE id = $1 FOR UPDATE", scheduleID)
	require.NoError(t, err)

	deleted := make(chan error, 1)
	go func() {
		_, deleteErr := repository.accounts.DeleteAccount(ctx, domainaccount.DeleteInput{
			UserID:    leaving.ID,
			DeletedAt: repository.now,
		})
		deleted <- deleteErr
	}()
	waitForLockWait(t, repository.pool)

	// The instance the runner is about to create: the old order held the group
	// lock while it waited for this schedule, so the two sides deadlocked here.
	_, err = run.Exec(ctx, `
		INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'expense', 'Rent', 'rent', 'USD', 2000, 'equal', $3, $4, $4, now(), now())
	`, instanceID, groupID, repository.now, member.ID)
	require.NoError(t, err, "the recurring instance deadlocked with the deletion")

	require.NoError(t, run.Commit(ctx))
	require.NoError(t, <-deleted)
}
