//go:build integration
// +build integration

package group

import (
	"context"
	"encoding/json"
	"sort"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var (
	ownerID        = uuid.MustParse("0195df03-b401-7000-8000-000000070001")
	aliceID        = uuid.MustParse("0195df03-b401-7000-8000-000000070002")
	placeholderID  = uuid.MustParse("0195df03-b401-7000-8000-000000070003")
	claimerID      = uuid.MustParse("0195df03-b401-7000-8000-000000070004")
	otherID        = uuid.MustParse("0195df03-b401-7000-8000-000000070005")
	groupID        = uuid.MustParse("0195df03-b401-7000-8000-000000070006")
	expenseID      = uuid.MustParse("0195df03-b401-7000-8000-000000070007")
	itemID         = uuid.MustParse("0195df03-b401-7000-8000-000000070008")
	commentID      = uuid.MustParse("0195df03-b401-7000-8000-000000070009")
	seedActivityID = uuid.MustParse("0195df03-b401-7000-8000-00000007000a")
	now            = time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC)
)

func newTestRepository(t *testing.T) (*GroupRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activityRepository := activityrepo.NewActivityRepository(queries, transactor)

	return NewGroupRepository(queries, transactor, activityRepository), pool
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

func insertGroupRow(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, name, inviteToken string, creatorID uuid.UUID, createdAt time.Time, archivedAt *time.Time) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at, archived_at)
		VALUES ($1, $2, 'home', 'USD', $3, $4, $5, $5, $6)
	`, id, name, inviteToken, creatorID, createdAt, archivedAt)
	require.NoError(t, err)
}

func insertGroupMember(t *testing.T, pool *pgxpool.Pool, group, person uuid.UUID) {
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

func insertExpense(t *testing.T, pool *pgxpool.Pool, id, group uuid.UUID, description string, date time.Time, creatorID uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'expense', $3, 'general', 'USD', 1000, 'exact', $4, $5, $5, now(), now())
	`, id, group, description, date, creatorID)
	require.NoError(t, err)
}

func nullableString(value string) any {
	if value == "" {
		return nil
	}

	return value
}

func person(id uuid.UUID, name string) domainuser.User {
	return domainuser.User{ID: id, Name: name}
}

func TestGroupRepositoryCreateGroup(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, aliceID, "Alice", "alice@example.com", "google-alice")
	insertUser(t, pool, placeholderID, "Grandma", "", "")

	created, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{
			{User: person(ownerID, "Owner")},
			{User: person(aliceID, "Alice")},
			{User: person(placeholderID, "Grandma")},
		},
	}, false)
	require.NoError(t, err)
	require.Equal(t, groupID, created.ID)
	require.Equal(t, "invite-token", created.InviteToken)
	require.Empty(t, cmp.Diff([]string{"Alice", "Grandma", "Owner"}, memberNames(created.Members)))

	var friendshipCount int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM friendships").Scan(&friendshipCount))
	require.Equal(t, 3, friendshipCount)

	activity, err := activityrepo.NewActivityRepository(sqlc.New(pool), repositorydb.NewPgxTransactor(pool)).ListFeed(t.Context(), domainactivity.FeedQuery{UserID: ownerID, Limit: 10})
	require.NoError(t, err)
	require.Len(t, activity.Items, 1)
	require.Equal(t, domainactivity.KindGroupCreated, activity.Items[0].Kind)
	require.Equal(t, "Flat", activity.Items[0].Payload.GroupName)
	require.True(t, activity.Items[0].Read)

	recipients, err := activityRecipients(t, pool, activity.Items[0].ID)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]uuid.UUID{aliceID, ownerID, placeholderID}, recipients, cmpopts.SortSlices(func(a, b uuid.UUID) bool { return a.String() < b.String() })))
}

func TestGroupRepositoryListGroupsOrdering(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")

	oldGroup := uuid.MustParse("0195df03-b401-7000-8000-000000070010")
	recentGroup := uuid.MustParse("0195df03-b401-7000-8000-000000070011")
	archivedGroup := uuid.MustParse("0195df03-b401-7000-8000-000000070012")
	archivedAt := now
	insertGroupRow(t, pool, oldGroup, "Old with expense", "token-old", ownerID, now.AddDate(0, 0, -3), nil)
	insertGroupRow(t, pool, recentGroup, "Recent", "token-recent", ownerID, now.AddDate(0, 0, -1), nil)
	insertGroupRow(t, pool, archivedGroup, "Archived", "token-archived", ownerID, now.AddDate(0, 0, -4), &archivedAt)
	insertGroupMember(t, pool, oldGroup, ownerID)
	insertGroupMember(t, pool, recentGroup, ownerID)
	insertGroupMember(t, pool, archivedGroup, ownerID)
	insertExpense(t, pool, expenseID, oldGroup, "Groceries", now, ownerID)

	groups, err := repository.ListGroupsForUser(t.Context(), ownerID, false)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Old with expense", "Recent"}, listGroupNames(groups)))

	groups, err = repository.ListGroupsForUser(t.Context(), ownerID, true)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Old with expense", "Recent", "Archived"}, listGroupNames(groups)))
}

func TestGroupRepositoryAddAndRemoveMember(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, aliceID, "Alice", "alice@example.com", "google-alice")

	created, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{{User: person(ownerID, "Owner")}},
	}, false)
	require.NoError(t, err)
	require.Len(t, created.Members, 1)

	withAlice, err := repository.AddMember(t.Context(), domaingroup.MemberAdd{
		GroupID: groupID, Person: person(aliceID, "Alice"), ActorUserID: ownerID, JoinedAt: now,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Alice", "Owner"}, memberNames(withAlice.Members)))

	var friendCount int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM friendships").Scan(&friendCount))
	require.Equal(t, 1, friendCount)

	_, err = repository.AddMember(t.Context(), domaingroup.MemberAdd{
		GroupID: groupID, Person: person(aliceID, "Alice"), ActorUserID: ownerID, JoinedAt: now,
	})
	require.ErrorIs(t, err, domaingroup.ErrAlreadyMember)

	after, err := repository.RemoveMember(t.Context(), domaingroup.MemberRemove{
		GroupID: groupID, Person: person(aliceID, "Alice"), ActorUserID: ownerID, RemovedAt: now,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Owner"}, memberNames(after.Members)))

	_, err = repository.RemoveMember(t.Context(), domaingroup.MemberRemove{
		GroupID: groupID, Person: person(aliceID, "Alice"), ActorUserID: ownerID, RemovedAt: now,
	})
	require.ErrorIs(t, err, domaingroup.ErrMemberNotFound)

	kind, recipients := latestActivity(t, pool, ownerID)
	require.Equal(t, domainactivity.KindMemberRemoved, kind)
	require.Empty(t, cmp.Diff([]uuid.UUID{ownerID}, recipients))
}

func TestGroupRepositoryAddMemberInheritsSmallestDefaultWeight(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "", "")
	insertUser(t, pool, aliceID, "Alice", "", "")
	insertUser(t, pool, placeholderID, "Grandma", "", "")

	weight := func(value int32) *int32 { return &value }
	_, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{
			{User: person(ownerID, "Owner"), DefaultWeight: weight(60)},
			{User: person(aliceID, "Alice"), DefaultWeight: weight(40)},
		},
	}, false)
	require.NoError(t, err)

	updated, err := repository.AddMember(t.Context(), domaingroup.MemberAdd{
		GroupID: groupID, Person: person(placeholderID, "Grandma"), ActorUserID: ownerID, JoinedAt: now,
	})
	require.NoError(t, err)

	grandma, ok := updated.Member(placeholderID)
	require.True(t, ok)
	require.NotNil(t, grandma.DefaultWeight)
	require.Equal(t, int32(40), *grandma.DefaultWeight)

	var rawPayload []byte
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT payload FROM activities WHERE kind = 'member_added' ORDER BY created_at DESC, id DESC LIMIT 1
	`).Scan(&rawPayload))
	var payload map[string]any
	require.NoError(t, json.Unmarshal(rawPayload, &payload))
	require.Equal(t, []any{"default_weights"}, payload["changed_fields"])
	require.Equal(t, placeholderID.String(), payload["subject_person_id"])
	require.NotContains(t, payload, "subject_person_name")
}

// A claim deletes the placeholder row, so every activity that named it has to
// name the claimer: the feed reads the name from users.
func TestGroupRepositoryClaimPlaceholderMovesSubjectActivitiesToTheClaimer(t *testing.T) {
	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, claimerID, "Claimer", "claimer@example.com", "google-claimer")
	insertUser(t, pool, placeholderID, "Grandma", "", "")

	weight := func(value int32) *int32 { return &value }
	_, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{
			{User: person(ownerID, "Owner"), DefaultWeight: weight(60)},
		},
	}, false)
	require.NoError(t, err)

	_, err = repository.AddMember(t.Context(), domaingroup.MemberAdd{
		GroupID: groupID, Person: person(placeholderID, "Grandma"), ActorUserID: ownerID, JoinedAt: now,
	})
	require.NoError(t, err)

	_, err = repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID:       groupID,
		PlaceholderID: placeholderID,
		ClaimerID:     claimerID,
		ActorUserID:   claimerID,
		ClaimedAt:     now,
	})
	require.NoError(t, err)

	for _, kind := range []string{"member_added", "placeholder_claimed"} {
		var payload map[string]any
		require.NoError(t, pool.QueryRow(t.Context(),
			"SELECT payload FROM activities WHERE kind = $1", kind,
		).Scan(&payload))
		require.Equal(t, claimerID.String(), payload["subject_person_id"], kind)
		require.NotContains(t, payload, "subject_person_name", kind)
	}

	var rows int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE id = $1", placeholderID).Scan(&rows))
	require.Zero(t, rows)
}

func TestGroupRepositoryJoinStoresSmallestLiveWeight(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "", "")
	insertUser(t, pool, aliceID, "Alice", "", "")
	insertUser(t, pool, otherID, "Deleted user", "", "")
	insertUser(t, pool, claimerID, "Claimer", "", "")
	_, err := pool.Exec(t.Context(), "UPDATE users SET deleted_at = now() WHERE id = $1", otherID)
	require.NoError(t, err)

	weight := func(value int32) *int32 { return &value }
	_, err = repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{
			{User: person(ownerID, "Owner"), DefaultWeight: weight(3)},
			{User: person(aliceID, "Alice"), DefaultWeight: weight(2)},
			{User: person(otherID, "Deleted user"), DefaultWeight: weight(1)},
		},
	}, false)
	require.NoError(t, err)

	joined, didJoin, err := repository.Join(t.Context(), domaingroup.Join{
		GroupID: groupID, Person: person(claimerID, "Claimer"), ActorUserID: claimerID, JoinedAt: now,
	})
	require.NoError(t, err)
	require.True(t, didJoin)
	claimer, ok := joined.Member(claimerID)
	require.True(t, ok)
	require.NotNil(t, claimer.DefaultWeight)
	require.Equal(t, int32(2), *claimer.DefaultWeight)

	var rawPayload []byte
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT payload FROM activities WHERE kind = 'member_joined' ORDER BY created_at DESC, id DESC LIMIT 1
	`).Scan(&rawPayload))
	var payload map[string]any
	require.NoError(t, json.Unmarshal(rawPayload, &payload))
	require.Equal(t, []any{"default_weights"}, payload["changed_fields"])
}

func TestGroupRepositoryJoin(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, claimerID, "Claimer", "claimer@example.com", "google-claimer")

	_, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{{User: person(ownerID, "Owner")}},
	}, false)
	require.NoError(t, err)

	joined, didJoin, err := repository.Join(t.Context(), domaingroup.Join{
		GroupID: groupID, Person: person(claimerID, "Claimer"), ActorUserID: claimerID, JoinedAt: now,
	})
	require.NoError(t, err)
	require.True(t, didJoin)
	require.Empty(t, cmp.Diff([]string{"Claimer", "Owner"}, memberNames(joined.Members)))

	kind, _ := latestActivity(t, pool, ownerID)
	require.Equal(t, domainactivity.KindMemberJoined, kind)

	again, didJoinAgain, err := repository.Join(t.Context(), domaingroup.Join{
		GroupID: groupID, Person: person(claimerID, "Claimer"), ActorUserID: claimerID, JoinedAt: now,
	})
	require.NoError(t, err)
	require.False(t, didJoinAgain)
	require.Len(t, again.Members, 2)

	var activityCount int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM activities WHERE kind = 'member_joined'").Scan(&activityCount))
	require.Equal(t, 1, activityCount)
}

func TestGroupRepositoryClaimPlaceholder(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, claimerID, "Grandma Real", "grandma@example.com", "google-grandma")
	insertUser(t, pool, otherID, "Other", "other@example.com", "google-other")
	insertGroupRow(t, pool, groupID, "Flat", "invite-token", ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, placeholderID)
	insertFriendship(t, pool, placeholderID, ownerID)
	insertFriendship(t, pool, placeholderID, claimerID)
	insertFriendship(t, pool, placeholderID, otherID)

	insertExpense(t, pool, expenseID, groupID, "Groceries", now, ownerID)
	_, err := pool.Exec(t.Context(), "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, 1000)", expenseID, placeholderID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, 1000)", expenseID, ownerID)
	require.NoError(t, err)
	otherExpenseID := uuid.MustParse("0195df03-b401-7000-8000-00000007000b")
	insertExpense(t, pool, otherExpenseID, groupID, "Placeholder share", now, ownerID)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, 500)", otherExpenseID, placeholderID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_items (id, expense_id, position, name, amount_minor) VALUES ($1, $2, 0, 'Pasta', 1000)", itemID, expenseID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_item_assignees (item_id, user_id) VALUES ($1, $2)", itemID, placeholderID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_comments (id, expense_id, user_id, body) VALUES ($1, $2, $3, 'Bought it')", commentID, expenseID, placeholderID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "UPDATE users SET created_by_user_id = $1 WHERE id = $2", placeholderID, otherID)
	require.NoError(t, err)

	_, err = pool.Exec(t.Context(), `
		INSERT INTO activities (id, actor_user_id, kind, group_id, expense_id, payload, created_at)
		VALUES ($1, $2, 'expense_created', $3, $4, '{"expense_description":"Groceries"}'::jsonb, $5)
	`, seedActivityID, placeholderID, groupID, expenseID, now.Add(-time.Hour))
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO activity_recipients (activity_id, user_id, read_at) VALUES ($1, $2, now()), ($1, $3, NULL)", seedActivityID, placeholderID, ownerID)
	require.NoError(t, err)

	claimed, err := repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID: groupID, ClaimerID: claimerID, PlaceholderID: placeholderID,
		ActorUserID: claimerID, ClaimedAt: now,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Grandma Real", "Owner"}, memberNames(claimed.Members)))

	var placeholderCount int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE id = $1", placeholderID).Scan(&placeholderCount))
	require.Zero(t, placeholderCount)

	assertUserReference(t, pool, "SELECT user_id FROM expense_payers WHERE expense_id = $1", expenseID, claimerID)
	assertUserReference(t, pool, "SELECT user_id FROM expense_shares WHERE expense_id = $1", otherExpenseID, claimerID)
	assertUserReference(t, pool, "SELECT user_id FROM expense_comments WHERE id = $1", commentID, claimerID)
	assertUserReference(t, pool, "SELECT user_id FROM expense_item_assignees WHERE item_id = $1", itemID, claimerID)
	assertUserReference(t, pool, "SELECT actor_user_id FROM activities WHERE id = $1", seedActivityID, claimerID)
	assertUserReference(t, pool, "SELECT created_by_user_id FROM users WHERE id = $1", otherID, claimerID)

	var friends int
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT count(*) FROM friendships
		WHERE (user_low_id = LEAST($1::uuid, $2::uuid) AND user_high_id = GREATEST($1::uuid, $2::uuid))
		   OR (user_low_id = LEAST($1::uuid, $3::uuid) AND user_high_id = GREATEST($1::uuid, $3::uuid))
	`, claimerID, ownerID, otherID).Scan(&friends))
	require.Equal(t, 2, friends)

	var selfPairs int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM friendships WHERE user_low_id = user_high_id").Scan(&selfPairs))
	require.Zero(t, selfPairs)

	kind, recipients := latestActivity(t, pool, ownerID)
	require.Equal(t, domainactivity.KindPlaceholderClaimed, kind)
	require.Empty(t, cmp.Diff([]uuid.UUID{claimerID, ownerID}, recipients, cmpopts.SortSlices(func(a, b uuid.UUID) bool { return a.String() < b.String() })))

	var subjectID string
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT payload ->> 'subject_person_id' FROM activities WHERE kind = 'placeholder_claimed'").Scan(&subjectID))
	require.Equal(t, claimerID.String(), subjectID)

	readAt, err := activityReadAt(t, pool, seedActivityID, claimerID)
	require.NoError(t, err)
	require.True(t, readAt.Valid)
}

// TestGroupRepositoryClaimPlaceholderMovesConversions covers the recorded
// conversions a merge touches: one the placeholder shares with someone else
// moves to the claimer, one the claimer shares with the placeholder goes, one
// the claimer shares with someone else stays, and group snapshots that name the
// placeholder are renamed, merging the leg the claimer already had.
func TestGroupRepositoryClaimPlaceholderMovesConversions(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, claimerID, "Grandma Real", "grandma@example.com", "google-grandma")
	insertUser(t, pool, otherID, "Other", "other@example.com", "google-other")
	insertGroupRow(t, pool, groupID, "Flat", "invite-token", ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, placeholderID)

	movedConversionID := uuid.MustParse("0195df03-b401-7000-8000-000000070030")
	insertDirectConversion(t, pool, movedConversionID, placeholderID, otherID, []domainconversion.Leg{
		{PersonID: otherID, From: []money.Money{{Currency: "USD", AmountMinor: 100}}, To: money.Money{Currency: "CAD", AmountMinor: 150}},
		{PersonID: placeholderID, From: []money.Money{{Currency: "USD", AmountMinor: -100}}, To: money.Money{Currency: "CAD", AmountMinor: -150}},
	})
	claimedConversionID := uuid.MustParse("0195df03-b401-7000-8000-000000070031")
	insertDirectConversion(t, pool, claimedConversionID, placeholderID, claimerID, []domainconversion.Leg{
		{PersonID: claimerID, From: []money.Money{{Currency: "USD", AmountMinor: 100}}, To: money.Money{Currency: "CAD", AmountMinor: 150}},
		{PersonID: placeholderID, From: []money.Money{{Currency: "USD", AmountMinor: -100}}, To: money.Money{Currency: "CAD", AmountMinor: -150}},
	})
	keptConversionID := uuid.MustParse("0195df03-b401-7000-8000-000000070032")
	insertDirectConversion(t, pool, keptConversionID, claimerID, otherID, []domainconversion.Leg{
		{PersonID: otherID, From: []money.Money{{Currency: "USD", AmountMinor: 40}}, To: money.Money{Currency: "CAD", AmountMinor: 60}},
	})
	groupConversionID := uuid.MustParse("0195df03-b401-7000-8000-000000070033")
	insertGroupConversion(t, pool, groupConversionID, groupID, []domainconversion.Leg{
		{PersonID: placeholderID, From: []money.Money{{Currency: "USD", AmountMinor: -40}}, To: money.Money{Currency: "CAD", AmountMinor: -60}},
		{PersonID: claimerID, From: []money.Money{{Currency: "USD", AmountMinor: -20}}, To: money.Money{Currency: "CAD", AmountMinor: -30}},
	})

	_, err := repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID: groupID, ClaimerID: claimerID, PlaceholderID: placeholderID, ActorUserID: claimerID, ClaimedAt: now,
	})
	require.NoError(t, err)

	low, high := conversionPair(t, pool, movedConversionID)
	require.Equal(t, []uuid.UUID{claimerID, otherID}, sortedIDs([]uuid.UUID{low, high}))
	require.Equal(t, []domainconversion.Leg{
		{PersonID: claimerID, From: []money.Money{{Currency: "USD", AmountMinor: -100}}, To: money.Money{Currency: "CAD", AmountMinor: -150}},
		{PersonID: otherID, From: []money.Money{{Currency: "USD", AmountMinor: 100}}, To: money.Money{Currency: "CAD", AmountMinor: 150}},
	}, conversionLegs(t, pool, movedConversionID), "the snapshot names the claimer")

	var claimedRows int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM currency_conversions WHERE id = $1", claimedConversionID).Scan(&claimedRows))
	require.Zero(t, claimedRows, "a conversion between the placeholder and the claimer has nothing left to hold")

	low, high = conversionPair(t, pool, keptConversionID)
	require.Equal(t, []uuid.UUID{claimerID, otherID}, sortedIDs([]uuid.UUID{low, high}))
	require.Equal(t, []domainconversion.Leg{
		{PersonID: otherID, From: []money.Money{{Currency: "USD", AmountMinor: 40}}, To: money.Money{Currency: "CAD", AmountMinor: 60}},
	}, conversionLegs(t, pool, keptConversionID))

	require.Equal(t, []domainconversion.Leg{
		{PersonID: claimerID, From: []money.Money{{Currency: "USD", AmountMinor: -60}}, To: money.Money{Currency: "CAD", AmountMinor: -90}},
	}, conversionLegs(t, pool, groupConversionID), "the two legs one person holds add up")
}

func insertDirectConversion(t *testing.T, pool *pgxpool.Pool, id, first, second uuid.UUID, legs []domainconversion.Leg) {
	t.Helper()

	snapshot, err := domainconversion.MarshalLegs(legs)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), `
		INSERT INTO currency_conversions (id, person_low_id, person_high_id, currency, rates_date, legs, created_by_user_id, created_at)
		VALUES ($1, LEAST($2::uuid, $3::uuid), GREATEST($2::uuid, $3::uuid), 'CAD', '2026-11-19', $4, $5, $6)
	`, id, first, second, snapshot, ownerID, now)
	require.NoError(t, err)
}

func insertGroupConversion(t *testing.T, pool *pgxpool.Pool, id, group uuid.UUID, legs []domainconversion.Leg) {
	t.Helper()

	snapshot, err := domainconversion.MarshalLegs(legs)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), `
		INSERT INTO currency_conversions (id, group_id, currency, rates_date, legs, created_by_user_id, created_at)
		VALUES ($1, $2, 'CAD', '2026-11-19', $3, $4, $5)
	`, id, group, snapshot, ownerID, now)
	require.NoError(t, err)
}

func conversionPair(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) (uuid.UUID, uuid.UUID) {
	t.Helper()

	var low, high uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(),
		"SELECT person_low_id, person_high_id FROM currency_conversions WHERE id = $1", id).Scan(&low, &high))

	return low, high
}

func conversionLegs(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) []domainconversion.Leg {
	t.Helper()

	var payload []byte
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT legs FROM currency_conversions WHERE id = $1", id).Scan(&payload))
	legs, err := domainconversion.UnmarshalLegs(payload)
	require.NoError(t, err)

	return legs
}

func sortedIDs(ids []uuid.UUID) []uuid.UUID {
	sorted := append([]uuid.UUID(nil), ids...)
	sort.Slice(sorted, func(a, b int) bool { return sorted[a].String() < sorted[b].String() })

	return sorted
}

func TestGroupRepositoryClaimPlaceholderReactivatesRemovedMembership(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, claimerID, "Grandma Real", "grandma@example.com", "google-grandma")
	insertGroupRow(t, pool, groupID, "Flat", "invite-token", ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, placeholderID)
	_, err := pool.Exec(t.Context(),
		"INSERT INTO group_members (group_id, user_id, joined_at, removed_at) VALUES ($1, $2, $3, $4)",
		groupID, claimerID, now.Add(-48*time.Hour), now.Add(-24*time.Hour),
	)
	require.NoError(t, err)

	claimed, err := repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID: groupID, ClaimerID: claimerID, PlaceholderID: placeholderID, ActorUserID: claimerID, ClaimedAt: now,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Grandma Real", "Owner"}, memberNames(claimed.Members)))

	var activeClaimerRows int
	require.NoError(t, pool.QueryRow(t.Context(),
		"SELECT count(*) FROM group_members WHERE group_id = $1 AND user_id = $2 AND removed_at IS NULL",
		groupID, claimerID,
	).Scan(&activeClaimerRows))
	require.Equal(t, 1, activeClaimerRows)

	var placeholderRows int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM group_members WHERE user_id = $1", placeholderID).Scan(&placeholderRows))
	require.Zero(t, placeholderRows)
}

func TestGroupRepositoryClaimPlaceholderRejectsClaimerAlreadyMember(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, claimerID, "Grandma Real", "grandma@example.com", "google-grandma")
	insertGroupRow(t, pool, groupID, "Flat", "invite-token", ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, placeholderID)
	insertGroupMember(t, pool, groupID, claimerID)

	_, err := repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID: groupID, ClaimerID: claimerID, PlaceholderID: placeholderID, ActorUserID: claimerID, ClaimedAt: now,
	})
	require.ErrorIs(t, err, domaingroup.ErrClaimAlreadyMember)

	var placeholderCount int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE id = $1", placeholderID).Scan(&placeholderCount))
	require.Equal(t, 1, placeholderCount)
}

func TestGroupRepositoryClaimPlaceholderRejectsSharedExpense(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, claimerID, "Grandma Real", "grandma@example.com", "google-grandma")
	insertGroupRow(t, pool, groupID, "Flat", "invite-token", ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, placeholderID)
	insertExpense(t, pool, expenseID, groupID, "Groceries", now, ownerID)
	_, err := pool.Exec(t.Context(), "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, 1000)", expenseID, placeholderID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, 1000)", expenseID, claimerID)
	require.NoError(t, err)

	_, err = repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID: groupID, ClaimerID: claimerID, PlaceholderID: placeholderID, ActorUserID: claimerID, ClaimedAt: now,
	})
	require.ErrorIs(t, err, domaingroup.ErrClaimExpenseConflict)

	assertUserReference(t, pool, "SELECT user_id FROM expense_payers WHERE expense_id = $1", expenseID, placeholderID)
	var placeholderCount int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE id = $1", placeholderID).Scan(&placeholderCount))
	require.Equal(t, 1, placeholderCount)
}

func TestGroupRepositoryClaimPlaceholderRequiresNameOnlyPlaceholder(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	withEmailID := uuid.MustParse("0195df03-b401-7000-8000-000000070020")
	insertUser(t, pool, withEmailID, "Grandma", "grandma@example.com", "")
	insertUser(t, pool, claimerID, "Grandma Real", "real-grandma@example.com", "google-grandma")
	insertGroupRow(t, pool, groupID, "Flat", "invite-token", ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, withEmailID)

	_, err := repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
		GroupID: groupID, ClaimerID: claimerID, PlaceholderID: withEmailID, ActorUserID: claimerID, ClaimedAt: now,
	})
	require.ErrorIs(t, err, domaingroup.ErrClaimNotAllowed)
}

func TestGroupRepositoryArchiveAndRotateInvite(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	_, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{{User: person(ownerID, "Owner")}},
	}, false)
	require.NoError(t, err)

	archivedAt := now.Add(time.Hour)
	archived, err := repository.SetArchived(t.Context(), domaingroup.ArchiveUpdate{
		ID: groupID, ArchivedAt: &archivedAt, ActorUserID: ownerID, UpdatedAt: archivedAt,
	})
	require.NoError(t, err)
	require.NotNil(t, archived.ArchivedAt)
	require.True(t, archived.ArchivedAt.Equal(archivedAt))

	unarchived, err := repository.SetArchived(t.Context(), domaingroup.ArchiveUpdate{
		ID: groupID, ArchivedAt: nil, ActorUserID: ownerID, UpdatedAt: archivedAt,
	})
	require.NoError(t, err)
	require.Nil(t, unarchived.ArchivedAt)

	rotated, err := repository.RotateInvite(t.Context(), domaingroup.RotateInvite{
		GroupID: groupID, InviteToken: "rotated-token", ActorUserID: ownerID, UpdatedAt: archivedAt,
	})
	require.NoError(t, err)
	require.Equal(t, "rotated-token", rotated.InviteToken)

	kind, _ := latestActivity(t, pool, ownerID)
	require.Equal(t, domainactivity.KindGroupUpdated, kind)
}

func TestGroupRepositoryDeleteArchivedGroup(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	_, err := repository.CreateGroup(t.Context(), domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: ownerID,
		CreatedAt: now, UpdatedAt: now,
		Members: []domaingroup.Member{{User: person(ownerID, "Owner")}},
	}, false)
	require.NoError(t, err)

	require.ErrorIs(t, repository.DeleteArchivedGroup(t.Context(), groupID), domaingroup.ErrGroupNotArchived)
	_, err = repository.GetGroup(t.Context(), groupID)
	require.NoError(t, err)

	archivedAt := now.Add(time.Hour)
	_, err = repository.SetArchived(t.Context(), domaingroup.ArchiveUpdate{
		ID: groupID, ArchivedAt: &archivedAt, ActorUserID: ownerID, UpdatedAt: archivedAt,
	})
	require.NoError(t, err)

	require.NoError(t, repository.DeleteArchivedGroup(t.Context(), groupID))
	_, err = repository.GetGroup(t.Context(), groupID)
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)

	unknownID := uuid.MustParse("0195df03-b401-7000-8000-000000070099")
	require.ErrorIs(t, repository.DeleteArchivedGroup(t.Context(), unknownID), domaingroup.ErrGroupNotFound)
}

func memberNames(members []domaingroup.Member) []string {
	names := make([]string, 0, len(members))
	for _, member := range members {
		names = append(names, member.User.Name)
	}

	return names
}

func listGroupNames(groups []domaingroup.Group) []string {
	names := make([]string, 0, len(groups))
	for _, group := range groups {
		names = append(names, group.Name)
	}

	return names
}

func latestActivity(t *testing.T, pool *pgxpool.Pool, recipientID uuid.UUID) (domainactivity.Kind, []uuid.UUID) {
	t.Helper()

	var activityID uuid.UUID
	var kind string
	require.NoError(t, pool.QueryRow(t.Context(), `
		SELECT a.id, a.kind
		FROM activities a
		JOIN activity_recipients ar ON ar.activity_id = a.id
		WHERE ar.user_id = $1
		ORDER BY a.created_at DESC, a.id DESC
		LIMIT 1
	`, recipientID).Scan(&activityID, &kind))

	recipients, err := activityRecipients(t, pool, activityID)
	require.NoError(t, err)

	return domainactivity.Kind(kind), recipients
}

func activityRecipients(t *testing.T, pool *pgxpool.Pool, activityID uuid.UUID) ([]uuid.UUID, error) {
	t.Helper()

	rows, err := pool.Query(t.Context(), "SELECT user_id FROM activity_recipients WHERE activity_id = $1", activityID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var recipients []uuid.UUID
	for rows.Next() {
		var id uuid.UUID
		if err := rows.Scan(&id); err != nil {
			return nil, err
		}
		recipients = append(recipients, id)
	}

	return recipients, rows.Err()
}

func assertUserReference(t *testing.T, pool *pgxpool.Pool, query string, arg uuid.UUID, want uuid.UUID) {
	t.Helper()

	var got uuid.UUID
	require.NoError(t, pool.QueryRow(t.Context(), query, arg).Scan(&got))
	require.Equal(t, want, got)
}

type readAtValue struct {
	Valid bool
}

func activityReadAt(t *testing.T, pool *pgxpool.Pool, activityID, userID uuid.UUID) (readAtValue, error) {
	t.Helper()

	var readAt *time.Time
	err := pool.QueryRow(t.Context(), "SELECT read_at FROM activity_recipients WHERE activity_id = $1 AND user_id = $2", activityID, userID).Scan(&readAt)
	if err != nil {
		return readAtValue{}, err
	}

	return readAtValue{Valid: readAt != nil}, nil
}

// An add takes the same group row lock the deletion takes, so the deletion
// cannot decide the group is empty between the add reading it and writing.
func TestAddMemberTakesTheGroupLock(t *testing.T) {
	repository, pool := newTestRepository(t)
	owner, friend, group := uuid.New(), uuid.New(), uuid.New()

	insertUser(t, pool, owner, "Owner User", "owner@example.com", "subject-owner")
	insertUser(t, pool, friend, "Friend User", "friend@example.com", "subject-friend")
	insertGroupRow(t, pool, group, "Shared flat", "invite-token", owner, now, nil)
	insertGroupMember(t, pool, group, owner)

	ctx := context.Background()

	// Hold the friend row so the add stops after it takes the group lock, at the
	// foreign key check of its group_members insert.
	blocker, err := pool.Begin(ctx)
	require.NoError(t, err)
	_, err = blocker.Exec(ctx, "SELECT id FROM users WHERE id = $1 FOR UPDATE", friend)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, addErr := repository.AddMember(ctx, domaingroup.MemberAdd{
			GroupID:     group,
			Person:      domainuser.User{ID: friend, Name: "Friend User"},
			ActorUserID: owner,
			JoinedAt:    now,
		})
		done <- addErr
	}()
	t.Cleanup(func() { _ = blocker.Rollback(ctx) })

	waitForBlockedBackend(t, pool)

	// FOR NO KEY UPDATE conflicts with the add's FOR UPDATE but not with the
	// foreign key's KEY SHARE, so only the explicit lock makes this wait.
	probe, err := pool.Begin(ctx)
	require.NoError(t, err)
	t.Cleanup(func() { _ = probe.Rollback(ctx) })
	_, err = probe.Exec(ctx, "SET LOCAL lock_timeout = '300ms'")
	require.NoError(t, err)
	_, err = probe.Exec(ctx, "SELECT id FROM groups WHERE id = $1 FOR NO KEY UPDATE", group)
	var pgErr *pgconn.PgError
	require.ErrorAs(t, err, &pgErr, "add member did not take the group row lock")
	require.Equal(t, "55P03", pgErr.Code)
	require.NoError(t, probe.Rollback(ctx))

	require.NoError(t, blocker.Rollback(ctx))
	require.NoError(t, <-done)
}

// waitForBlockedBackend waits until another backend of this database waits on a
// lock, which is the add stopped at the friend row.
func waitForBlockedBackend(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var waiting int
		require.NoError(t, pool.QueryRow(t.Context(), `
			SELECT count(*)
			FROM pg_stat_activity
			WHERE datname = current_database()
			  AND state = 'active'
			  AND wait_event_type = 'Lock'
		`).Scan(&waiting))
		if waiting > 0 {
			return
		}

		time.Sleep(10 * time.Millisecond)
	}

	t.Fatal("add member never blocked on the friend row")
}

func TestGroupRepositoryClaimPlaceholderRefusesAPersonClaimedWhileItWaits(t *testing.T) {
	t.Parallel()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, ownerID, "Owner", "owner@example.com", "google-owner")
	insertUser(t, pool, placeholderID, "Grandma", "", "")
	insertUser(t, pool, claimerID, "Grandma Real", "grandma@example.com", "google-grandma")
	insertGroupRow(t, pool, groupID, "Shared flat", "invite-"+groupID.String(), ownerID, now, nil)
	insertGroupMember(t, pool, groupID, ownerID)
	insertGroupMember(t, pool, groupID, placeholderID)

	tx, err := pool.BeginTx(t.Context(), pgx.TxOptions{})
	require.NoError(t, err)
	defer func() { _ = tx.Rollback(t.Context()) }()
	_, err = tx.Exec(t.Context(), "SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", placeholderID)
	require.NoError(t, err)
	_, err = tx.Exec(t.Context(),
		"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) "+
			"VALUES (gen_random_uuid(), $1, 'google', 'google-placeholder-race', NULL, TRUE, now(), now())",
		placeholderID)
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, claimErr := repository.ClaimPlaceholder(t.Context(), domaingroup.Claim{
			GroupID:       groupID,
			ClaimerID:     claimerID,
			PlaceholderID: placeholderID,
			ActorUserID:   claimerID,
			ClaimedAt:     now,
		})
		done <- claimErr
	}()

	waitForBlockedBackend(t, pool)
	require.NoError(t, tx.Commit(t.Context()))
	require.ErrorIs(t, <-done, domaingroup.ErrClaimNotAllowed)

	var people int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM users WHERE id = $1 AND deleted_at IS NULL", placeholderID).Scan(&people))
	require.Equal(t, 1, people)
	var identities int
	require.NoError(t, pool.QueryRow(t.Context(), "SELECT count(*) FROM sign_in_identities WHERE user_id = $1", placeholderID).Scan(&identities))
	require.Equal(t, 1, identities)
}
