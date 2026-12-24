//go:build integration
// +build integration

package account_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	accountrepo "github.com/pl3lee/chipin/api/internal/repository/account"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	identityrepo "github.com/pl3lee/chipin/api/internal/repository/identity"
	userrepo "github.com/pl3lee/chipin/api/internal/repository/user"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

type fixture struct {
	pool       *pgxpool.Pool
	queries    *sqlc.Queries
	accounts   *accountrepo.AccountRepositoryImpl
	identities *identityrepo.SignInRepositoryImpl
	users      *userrepo.UserRepositoryImpl
	now        time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)

	return &fixture{
		pool:       pool,
		queries:    queries,
		accounts:   accountrepo.NewAccountRepository(queries, transactor),
		identities: identityrepo.NewSignInRepository(queries, transactor),
		users:      userrepo.NewUserRepository(queries),
		now:        time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC),
	}
}

func (f *fixture) createPerson(t *testing.T, email string, name string) domainuser.User {
	t.Helper()

	resolved, err := f.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:            uuid.New(),
			Provider:      domainidentity.ProviderGoogle,
			Subject:       "google-" + uuid.NewString(),
			Email:         email,
			EmailVerified: true,
			CreatedAt:     f.now,
			UpdatedAt:     f.now,
		},
		NewUser: domainuser.User{
			ID:        uuid.New(),
			Name:      name,
			AvatarURL: "https://images.example.test/" + name + ".png",
			CreatedAt: f.now,
			UpdatedAt: f.now,
		},
	})
	require.NoError(t, err)

	return resolved.User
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

// Deleting an account takes every identity with it and queues the Apple refresh
// token in the same transaction, so a committed deletion can never lose the
// token it still owes Apple.
func TestDeleteAccountRemovesIdentitiesAndQueuesAppleTokens(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	resolved, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:                 uuid.New(),
			Provider:           domainidentity.ProviderApple,
			Subject:            "apple-leaving",
			ClientID:           "app.chipin.web",
			Email:              "leaving@example.com",
			EmailVerified:      true,
			EmailAuthoritative: true,
			RefreshToken:       "apple-refresh-token",
			CreatedAt:          repository.now,
			UpdatedAt:          repository.now,
		},
		NewUser: domainuser.User{
			ID:        uuid.New(),
			Name:      "Leaving User",
			CreatedAt: repository.now,
			UpdatedAt: repository.now,
		},
	})
	require.NoError(t, err)
	require.True(t, resolved.Identity.EmailAuthoritative)

	result, err := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    resolved.User.ID,
		DeletedAt: repository.now,
	})
	require.NoError(t, err)
	require.Len(t, result.AppleTokenRevocations, 1)
	require.Empty(t, cmp.Diff("apple-refresh-token", result.AppleTokenRevocations[0].RefreshToken))
	require.Equal(t, uuid.Version(7), result.AppleTokenRevocations[0].ID.Version(), "queued revocations use time-ordered UUIDs")

	var identities int
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE user_id = $1::uuid", resolved.User.ID).Scan(&identities))
	require.Zero(t, identities)

	var email *string
	var deletedAt *time.Time
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT email, deleted_at FROM users WHERE id = $1::uuid", resolved.User.ID).Scan(&email, &deletedAt))
	require.Nil(t, email)
	require.NotNil(t, deletedAt)

	pending, err := repository.accounts.ListPendingAppleTokenRevocations(t.Context())
	require.NoError(t, err)
	require.Len(t, pending, 1)
	require.Equal(t, int32(0), pending[0].Attempts)
}

// A failed revoke is recorded and the row stays for the worker's next pass; a
// successful one deletes it.
func TestAppleTokenRevocationRetriesUntilItSucceeds(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	resolved, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:           uuid.New(),
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-retry",
			ClientID:     "app.chipin.mobile",
			RefreshToken: "retry-refresh-token",
			CreatedAt:    repository.now,
			UpdatedAt:    repository.now,
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Retry User", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)
	result, err := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    resolved.User.ID,
		DeletedAt: repository.now,
	})
	require.NoError(t, err)
	require.Len(t, result.AppleTokenRevocations, 1)
	revocationID := result.AppleTokenRevocations[0].ID

	require.NoError(t, repository.accounts.RecordAppleTokenRevocationFailure(t.Context(), revocationID, repository.now))
	pending, err := repository.accounts.ListPendingAppleTokenRevocations(t.Context())
	require.NoError(t, err)
	require.Len(t, pending, 1)
	require.Equal(t, int32(1), pending[0].Attempts)
	require.NotNil(t, pending[0].LastAttemptAt)

	require.NoError(t, repository.accounts.DeleteAppleTokenRevocation(t.Context(), revocationID))
	pending, err = repository.accounts.ListPendingAppleTokenRevocations(t.Context())
	require.NoError(t, err)
	require.Empty(t, pending)
}

// Signing in after the deletion creates a new person: the identity rows went
// with the deleted person, so the same Apple subject is free again.
func TestSignInAfterDeletionCreatesANewPerson(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	first, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:            uuid.New(),
			Provider:      domainidentity.ProviderApple,
			Subject:       "apple-again",
			ClientID:      "app.chipin.web",
			Email:         "again@example.com",
			EmailVerified: true,
			CreatedAt:     repository.now,
			UpdatedAt:     repository.now,
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "First Person", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)

	_, err = repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    first.User.ID,
		DeletedAt: repository.now.Add(time.Minute),
	})
	require.NoError(t, err)

	second, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:            uuid.New(),
			Provider:      domainidentity.ProviderApple,
			Subject:       "apple-again",
			ClientID:      "app.chipin.web",
			Email:         "again@example.com",
			EmailVerified: true,
			CreatedAt:     repository.now.Add(2 * time.Minute),
			UpdatedAt:     repository.now.Add(2 * time.Minute),
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Second Person", CreatedAt: repository.now.Add(2 * time.Minute), UpdatedAt: repository.now.Add(2 * time.Minute)},
	})
	require.NoError(t, err)
	require.NotEqual(t, first.User.ID, second.User.ID)
	require.Equal(t, "again@example.com", second.User.Email, "the deleted person's email is free again")

	var deletedAt *time.Time
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT deleted_at FROM users WHERE id = $1::uuid", first.User.ID).Scan(&deletedAt))
	require.NotNil(t, deletedAt)
}

// An Apple member is a member, not a placeholder: a shared group stays when the
// other person deletes their account, because the Apple member still signs in.
func TestSharedGroupStaysWhenAMemberDeletesIfTheOtherIsAppleOnly(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	leaving := repository.createPerson(t, "leaving@example.com", "Leaving User")
	appleMember, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:            uuid.New(),
			Provider:      domainidentity.ProviderApple,
			Subject:       "apple-stays",
			ClientID:      "app.chipin.web",
			Email:         "stays@example.com",
			EmailVerified: true,
			CreatedAt:     repository.now,
			UpdatedAt:     repository.now,
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Apple Member", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)

	groupID := uuid.New()
	_, err = repository.pool.Exec(t.Context(), "INSERT INTO groups (id, name, default_currency, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1, 'Flat', 'USD', $2, $3, $4, $4)",
		groupID, "invite-"+groupID.String(), leaving.ID, repository.now)
	require.NoError(t, err)
	_, err = repository.pool.Exec(t.Context(), "INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3), ($1, $4, $3)",
		groupID, leaving.ID, repository.now, appleMember.User.ID)
	require.NoError(t, err)

	_, err = repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    leaving.ID,
		DeletedAt: repository.now.Add(time.Minute),
	})
	require.NoError(t, err)

	var groups int
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT count(*) FROM groups WHERE id = $1", groupID).Scan(&groups))
	require.Equal(t, 1, groups, "the Apple member still signs in, so the group is not private to the leaving person")
}

// A sign-in and a deletion for the same person take the same rows in different
// orders. Neither may deadlock: the sign-in either finishes first or sees the
// person deleted, and Postgres never kills one side with 40P01.
func TestDeleteAccountSerializesWithSignInForTheSamePerson(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	person := repository.createPerson(t, "race@example.com", "Race User")

	var signInErr error
	var deleteErr error
	var resolved domainidentity.Resolved
	start := make(chan struct{})
	done := make(chan struct{}, 2)
	go func() {
		defer func() { done <- struct{}{} }()
		<-start
		resolved, signInErr = repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
			Identity: domainidentity.Identity{
				ID:            uuid.New(),
				Provider:      domainidentity.ProviderGoogle,
				Subject:       "google-race",
				Email:         "race@example.com",
				EmailVerified: true,
				CreatedAt:     repository.now,
				UpdatedAt:     repository.now,
			},
			NewUser: domainuser.User{ID: uuid.New(), Name: "Race User", CreatedAt: repository.now, UpdatedAt: repository.now},
		})
	}()
	go func() {
		defer func() { done <- struct{}{} }()
		<-start
		_, deleteErr = repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
			UserID:    person.ID,
			DeletedAt: repository.now.Add(time.Minute),
		})
	}()

	close(start)
	<-done
	<-done

	require.NoError(t, deleteErr)
	var pgErr *pgconn.PgError
	if errors.As(signInErr, &pgErr) {
		require.NotEqual(t, "40P01", pgErr.Code, "a deadlock between the sign-in and the deletion")
	}
	if signInErr != nil {
		require.ErrorIs(t, signInErr, domainidentity.ErrPersonDeleted)
		return
	}
	require.NotEqual(t, uuid.Nil, resolved.User.ID)
}

// A refresh sign-in that commits before the deletion deletes the identities
// stores a new token. It must be queued too, or Apple never hears about it.
func TestDeleteAccountRefusesARefreshThatWaitsForTheIdentityDelete(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	created, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:           uuid.New(),
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-refresh-race",
			ClientID:     "app.chipin.web",
			RefreshToken: "old-token",
			CreatedAt:    repository.now,
			UpdatedAt:    repository.now,
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Refresh User", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)

	tx, err := repository.pool.BeginTx(t.Context(), pgx.TxOptions{})
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()
	_, err = tx.Exec(t.Context(), "SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", created.User.ID)
	require.NoError(t, err)
	_, err = tx.Exec(t.Context(), "INSERT INTO apple_token_revocations (id, user_id, client_id, refresh_token, created_at) SELECT gen_random_uuid(), user_id, client_id, refresh_token, $2 FROM sign_in_identities WHERE user_id = $1 AND provider = 'apple'", created.User.ID, repository.now)
	require.NoError(t, err)

	type result struct {
		resolved domainidentity.Resolved
		err      error
	}
	done := make(chan result, 1)
	go func() {
		resolved, signInErr := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
			Identity: domainidentity.Identity{
				ID:           uuid.New(),
				Provider:     domainidentity.ProviderApple,
				Subject:      "apple-refresh-race",
				ClientID:     "app.chipin.web",
				RefreshToken: "new-token",
				CreatedAt:    repository.now,
				UpdatedAt:    repository.now,
			},
			NewUser: domainuser.User{ID: uuid.New(), Name: "Refresh User", CreatedAt: repository.now, UpdatedAt: repository.now},
		})
		done <- result{resolved: resolved, err: signInErr}
	}()

	// The deletion has held the person row since the queue insert, so the
	// refresh must be waiting there and can only fail once the deletion commits.
	waitForLockWait(t, repository.pool)
	_, err = tx.Exec(t.Context(), "DELETE FROM sign_in_identities WHERE user_id = $1", created.User.ID)
	require.NoError(t, err)
	_, err = tx.Exec(t.Context(), "UPDATE users SET email = NULL, deleted_at = $2 WHERE id = $1", created.User.ID, repository.now)
	require.NoError(t, err)
	require.NoError(t, tx.Commit(t.Context()))
	signIn := <-done
	require.ErrorIs(t, signIn.err, domainidentity.ErrPersonDeleted)

	var queuedNew int
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT count(*) FROM apple_token_revocations WHERE refresh_token = 'new-token'").Scan(&queuedNew))
	require.Zero(t, queuedNew)
}

func TestDeleteAccountQueuesARefreshThatCompletedFirst(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	resolved, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:           uuid.New(),
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-refresh-first",
			ClientID:     "app.chipin.web",
			RefreshToken: "old-token",
			CreatedAt:    repository.now,
			UpdatedAt:    repository.now,
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Refresh First", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)

	_, err = repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:           uuid.New(),
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-refresh-first",
			ClientID:     "app.chipin.mobile",
			RefreshToken: "new-token",
			CreatedAt:    repository.now.Add(time.Minute),
			UpdatedAt:    repository.now.Add(time.Minute),
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Refresh First", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)

	result, err := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{UserID: resolved.User.ID, DeletedAt: repository.now})
	require.NoError(t, err)
	require.Len(t, result.AppleTokenRevocations, 1)
	require.Equal(t, "new-token", result.AppleTokenRevocations[0].RefreshToken)
	require.Equal(t, "app.chipin.mobile", result.AppleTokenRevocations[0].ClientID)
}

func TestDeleteAccountSerializesWithRefreshSignIn(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	created, err := repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:           uuid.New(),
			Provider:     domainidentity.ProviderApple,
			Subject:      "apple-refresh-lock",
			ClientID:     "app.chipin.web",
			RefreshToken: "first-token",
			CreatedAt:    repository.now,
			UpdatedAt:    repository.now,
		},
		NewUser: domainuser.User{ID: uuid.New(), Name: "Lock User", CreatedAt: repository.now, UpdatedAt: repository.now},
	})
	require.NoError(t, err)

	var signInErr error
	var deleteErr error
	start := make(chan struct{})
	done := make(chan struct{}, 2)
	go func() {
		defer func() { done <- struct{}{} }()
		<-start
		_, signInErr = repository.identities.ResolveSignIn(t.Context(), domainidentity.ResolveInput{
			Identity: domainidentity.Identity{
				ID:           uuid.New(),
				Provider:     domainidentity.ProviderApple,
				Subject:      "apple-refresh-lock",
				ClientID:     "app.chipin.web",
				RefreshToken: "second-token",
				CreatedAt:    repository.now,
				UpdatedAt:    repository.now,
			},
			NewUser: domainuser.User{ID: uuid.New(), Name: "Lock User", CreatedAt: repository.now, UpdatedAt: repository.now},
		})
	}()
	go func() {
		defer func() { done <- struct{}{} }()
		<-start
		_, deleteErr = repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
			UserID:    created.User.ID,
			DeletedAt: repository.now.Add(time.Minute),
		})
	}()

	close(start)
	<-done
	<-done

	require.NoError(t, deleteErr)
	var pgErr *pgconn.PgError
	if errors.As(signInErr, &pgErr) {
		require.NotEqual(t, "40P01", pgErr.Code, "a deadlock between the refresh and the deletion")
	}
}

func TestDeleteAccountKeepsAGroupClaimedWhileItWaits(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	leaving := repository.createPerson(t, "leaving@example.com", "Leaving User")
	placeholderID := uuid.New()
	_, err := repository.pool.Exec(t.Context(),
		"INSERT INTO users (id, name, created_at, updated_at) VALUES ($1, 'Placeholder', $2, $2)",
		placeholderID, repository.now)
	require.NoError(t, err)
	groupID := uuid.New()
	insertGroup(t, repository.pool, groupID, leaving.ID, placeholderID)

	tx, err := repository.pool.BeginTx(t.Context(), pgx.TxOptions{})
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()
	_, err = tx.Exec(t.Context(), "SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", placeholderID)
	require.NoError(t, err)
	_, err = tx.Exec(t.Context(),
		"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) "+
			"VALUES (gen_random_uuid(), $1, 'google', 'google-group-race', NULL, TRUE, now(), now())",
		placeholderID)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, deleteErr := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
			UserID:    leaving.ID,
			DeletedAt: repository.now,
		})
		done <- deleteErr
	}()

	var deletionErr error
	finished := false
	blocked := false
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		select {
		case deletionErr = <-done:
			finished = true
		default:
		}
		if finished {
			break
		}

		var waiting int
		require.NoError(t, repository.pool.QueryRow(t.Context(), `
			SELECT count(*) FROM pg_stat_activity
			WHERE datname = current_database() AND wait_event_type = 'Lock'
		`).Scan(&waiting))
		if waiting > 0 {
			blocked = true
			break
		}

		time.Sleep(10 * time.Millisecond)
	}
	require.True(t, finished || blocked, "the deletion neither finished nor waited")

	require.NoError(t, tx.Commit(t.Context()))
	if !finished {
		deletionErr = <-done
	}
	require.NoError(t, deletionErr)

	var groups int
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT count(*) FROM groups WHERE id = $1", groupID).Scan(&groups))
	require.Equal(t, 1, groups, "the group is not private once the placeholder signs in")
	var identities int
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE user_id = $1", placeholderID).Scan(&identities))
	require.Equal(t, 1, identities)
}

func TestListPendingAppleTokenRevocationsPutsNeverAttemptedTokensFirst(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	person := repository.createPerson(t, "order@example.com", "Order")
	fresh := uuid.New()
	stuck := uuid.New()
	_, err := repository.pool.Exec(t.Context(),
		"INSERT INTO apple_token_revocations (id, user_id, client_id, refresh_token, created_at, attempts, last_attempt_at) VALUES "+
			"($1, $2, 'app.chipin.web', 'fresh', $4, 0, NULL), "+
			"($3, $2, 'app.chipin.web', 'stuck', $5, 9, $4)",
		fresh, person.ID, stuck, repository.now, repository.now.Add(-time.Hour))
	require.NoError(t, err)

	pending, err := repository.accounts.ListPendingAppleTokenRevocations(t.Context())
	require.NoError(t, err)
	require.Len(t, pending, 2)
	require.Equal(t, fresh, pending[0].ID)
	require.Equal(t, stuck, pending[1].ID)
}

func TestDeleteAccountReturnsTheLocalAvatarForCleanup(t *testing.T) {
	t.Parallel()

	repository := newFixture(t)
	person := repository.createPerson(t, "avatar-leaving@example.com", "Avatar Leaving User")
	avatarURL := domainavatar.LocalURL(uuid.New())
	_, err := repository.pool.Exec(t.Context(), "UPDATE users SET avatar_url = $2 WHERE id = $1::uuid", person.ID, avatarURL)
	require.NoError(t, err)

	result, err := repository.accounts.DeleteAccount(t.Context(), domainaccount.DeleteInput{
		UserID:    person.ID,
		DeletedAt: repository.now,
	})
	require.NoError(t, err)
	require.Equal(t, avatarURL, result.AvatarURL)

	var stored string
	require.NoError(t, repository.pool.QueryRow(t.Context(), "SELECT avatar_url FROM users WHERE id = $1::uuid", person.ID).Scan(&stored))
	require.Empty(t, stored)
}
