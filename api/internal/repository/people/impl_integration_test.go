//go:build integration
// +build integration

package people

import (
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var (
	meID       = uuid.MustParse("0195df03-b401-7000-8000-000000060001")
	aliceID    = uuid.MustParse("0195df03-b401-7000-8000-000000060002")
	bobID      = uuid.MustParse("0195df03-b401-7000-8000-000000060003")
	zoeID      = uuid.MustParse("0195df03-b401-7000-8000-000000060004")
	strangerID = uuid.MustParse("0195df03-b401-7000-8000-000000060005")
	groupID    = uuid.MustParse("0195df03-b401-7000-8000-000000060006")
)

func newTestRepository(t *testing.T) (*PeopleRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)

	return NewPeopleRepository(sqlc.New(pool), repositorydb.NewPgxTransactor(pool)), pool
}

func insertUser(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, name, email, googleSubject string) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO users (id, email, name, created_at, updated_at)
		VALUES ($1, $2, $3, now(), now())
	`, id, nullableString(email), name)
	require.NoError(t, err)

	if googleSubject != "" {
		_, err = pool.Exec(t.Context(), `
			INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at)
			VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, now(), now())
		`, id, googleSubject, nullableString(email))
		require.NoError(t, err)
	}
}

func insertGroup(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, name, inviteToken string, creatorID uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'home', 'USD', $3, $4, now(), now())
	`, id, name, inviteToken, creatorID)
	require.NoError(t, err)
}

func insertGroupMember(t *testing.T, pool *pgxpool.Pool, group uuid.UUID, person uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, now())
	`, group, person)
	require.NoError(t, err)
}

func insertFriendship(t *testing.T, pool *pgxpool.Pool, first, second uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO friendships (user_low_id, user_high_id)
		VALUES (LEAST($1::uuid, $2::uuid), GREATEST($1::uuid, $2::uuid))
	`, first, second)
	require.NoError(t, err)
}

func nullableString(value string) any {
	if value == "" {
		return nil
	}

	return value
}

func TestPeopleRepositorySearchPeople(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	insertUser(t, pool, aliceID, "Alice", "alice@example.com", "google-alice")
	insertUser(t, pool, bobID, "Bob", "bob@example.com", "google-bob")
	insertUser(t, pool, zoeID, "Zoe", "", "")
	insertUser(t, pool, strangerID, "Stranger", "stranger@example.com", "google-stranger")
	insertGroup(t, pool, groupID, "Flat", "invite-token", meID)
	insertGroupMember(t, pool, groupID, meID)
	insertGroupMember(t, pool, groupID, bobID)
	insertGroupMember(t, pool, groupID, zoeID)
	insertFriendship(t, pool, meID, aliceID)

	people, err := repository.SearchPeople(t.Context(), meID, "")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Alice", "Bob", "Zoe"}, names(people)))

	filtered, err := repository.SearchPeople(t.Context(), meID, "bo")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Bob"}, names(filtered)))

	byEmail, err := repository.SearchPeople(t.Context(), meID, "ALICE@EXAMPLE")
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Alice"}, names(byEmail)))
}

func TestPeopleRepositoryListFriends(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	insertUser(t, pool, aliceID, "Zoe", "zoe@example.com", "google-zoe")
	insertUser(t, pool, bobID, "Alice", "alice@example.com", "google-alice")
	insertFriendship(t, pool, meID, aliceID)
	insertFriendship(t, pool, meID, bobID)

	friends, err := repository.ListFriends(t.Context(), meID)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Alice", "Zoe"}, names(friends)))
}

func TestPeopleRepositoryFriendshipsAreCanonical(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	insertUser(t, pool, aliceID, "Alice", "alice@example.com", "google-alice")

	require.NoError(t, repository.AddFriend(t.Context(), aliceID, meID))
	require.NoError(t, repository.AddFriend(t.Context(), meID, aliceID))

	var count int
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT count(*) FROM friendships
		WHERE user_low_id = LEAST($1::uuid, $2::uuid) AND user_high_id = GREATEST($1::uuid, $2::uuid)
	`, meID, aliceID).Scan(&count))
	require.Equal(t, 1, count)

	friends, err := repository.IsFriend(t.Context(), meID, aliceID)
	require.NoError(t, err)
	require.True(t, friends)
	friends, err = repository.IsFriend(t.Context(), aliceID, meID)
	require.NoError(t, err)
	require.True(t, friends)

	require.NoError(t, repository.DeleteFriend(t.Context(), meID, aliceID))
	friends, err = repository.IsFriend(t.Context(), meID, aliceID)
	require.NoError(t, err)
	require.False(t, friends)

	require.NoError(t, repository.DeleteFriend(t.Context(), meID, aliceID))
}

func TestPeopleRepositoryIsKnownPerson(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	insertUser(t, pool, aliceID, "Alice", "alice@example.com", "google-alice")
	insertUser(t, pool, bobID, "Bob", "bob@example.com", "google-bob")
	insertUser(t, pool, strangerID, "Stranger", "stranger@example.com", "google-stranger")
	insertGroup(t, pool, groupID, "Flat", "invite-token", meID)
	insertGroupMember(t, pool, groupID, meID)
	insertGroupMember(t, pool, groupID, bobID)
	insertFriendship(t, pool, meID, aliceID)

	known, err := repository.IsKnownPerson(t.Context(), meID, aliceID)
	require.NoError(t, err)
	require.True(t, known)

	known, err = repository.IsKnownPerson(t.Context(), meID, bobID)
	require.NoError(t, err)
	require.True(t, known)

	known, err = repository.IsKnownPerson(t.Context(), meID, strangerID)
	require.NoError(t, err)
	require.False(t, known)
}

func TestPeopleRepositoryUpdatePlaceholder(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	placeholderID := uuid.MustParse("0195df03-b401-7000-8000-000000060007")
	memberID := uuid.MustParse("0195df03-b401-7000-8000-000000060008")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, memberID, "Sam", "sam@example.com", "google-sam")

	updated, err := repository.UpdatePerson(t.Context(), domainuser.User{
		ID: placeholderID, Name: "Margaret", Email: "margaret@example.com",
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainuser.User{
		ID: placeholderID, Name: "Margaret", Email: "margaret@example.com",
		DefaultCurrency: domainuser.DefaultCurrency,
	}, updated, cmpopts.IgnoreFields(domainuser.User{}, "CreatedAt", "UpdatedAt")))

	_, err = repository.UpdatePerson(t.Context(), domainuser.User{ID: memberID, Name: "Samuel"})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)

	_, err = repository.UpdatePerson(t.Context(), domainuser.User{ID: placeholderID, Name: "Margaret", Email: "sam@example.com"})
	require.ErrorIs(t, err, domainuser.ErrUserAlreadyExists)
}

func TestPeopleRepositoryFindPersonByEmail(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, aliceID, "Alice", "alice@example.com", "google-alice")

	found, err := repository.FindPersonByEmail(t.Context(), "ALICE@example.com")
	require.NoError(t, err)
	require.Equal(t, aliceID, found.ID)

	_, err = repository.FindPersonByEmail(t.Context(), "missing@example.com")
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
}

func TestPeopleRepositorySearchPeopleLimit(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	for i := range 25 {
		id := uuid.MustParse("0195df03-b401-7000-8000-0000000610" + twoDigits(i))
		insertUser(t, pool, id, "Friend "+twoDigits(i), "", "google-friend-"+twoDigits(i))
		insertFriendship(t, pool, meID, id)
	}

	people, err := repository.SearchPeople(t.Context(), meID, "")
	require.NoError(t, err)
	require.Len(t, people, 20)
}

func TestPeopleRepositoryListKnownPeopleUncapped(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	for i := range 25 {
		id := uuid.MustParse("0195df03-b401-7000-8000-0000000610" + twoDigits(i))
		insertUser(t, pool, id, "Friend "+twoDigits(i), "", "google-friend-"+twoDigits(i))
		insertFriendship(t, pool, meID, id)
	}

	people, err := repository.ListKnownPeople(t.Context(), meID)
	require.NoError(t, err)
	require.Len(t, people, 25)
	require.Equal(t, "Friend 24", people[len(people)-1].Name)
}

func twoDigits(value int) string {
	return string(rune('0'+value/10)) + string(rune('0'+value%10))
}

func names(people []domainuser.User) []string {
	values := make([]string, 0, len(people))
	for _, person := range people {
		values = append(values, person.Name)
	}

	return values
}

func TestPeopleRepositoryUpdatePersonRefusesAPersonClaimedWhileItWaits(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	personID := uuid.New()
	insertUser(t, pool, personID, "Placeholder", "placeholder@example.com", "")

	tx, err := pool.BeginTx(t.Context(), pgx.TxOptions{})
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()
	_, err = tx.Exec(t.Context(), "SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", personID)
	require.NoError(t, err)
	_, err = tx.Exec(t.Context(),
		"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, email_authoritative, created_at, updated_at) "+
			"VALUES (gen_random_uuid(), $1, 'google', 'google-claimed', 'placeholder@example.com', TRUE, TRUE, now(), now())",
		personID)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, updateErr := repository.UpdatePerson(t.Context(), domainuser.User{
			ID:        personID,
			Name:      "Hacked",
			Email:     "hacked@example.com",
			UpdatedAt: time.Now().UTC(),
		})
		done <- updateErr
	}()

	waitForPersonLockWait(t, pool)
	require.NoError(t, tx.Commit(t.Context()))
	require.Error(t, <-done)

	var name, email string
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT name, email FROM users WHERE id = $1", personID).Scan(&name, &email))
	require.Equal(t, "Placeholder", name)
	require.Equal(t, "placeholder@example.com", email)
}

func waitForPersonLockWait(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(),
			"SELECT count(*) FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'").
			Scan(&waiting))
		if waiting > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}

	require.FailNow(t, "the update never waited for the person")
}
