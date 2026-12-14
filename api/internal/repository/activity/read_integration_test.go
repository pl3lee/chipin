//go:build integration
// +build integration

package activity

import (
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var (
	meID               = uuid.MustParse("0195df03-b401-7000-8000-000000080001")
	friendID           = uuid.MustParse("0195df03-b401-7000-8000-000000080002")
	strangerID         = uuid.MustParse("0195df03-b401-7000-8000-000000080003")
	groupID            = uuid.MustParse("0195df03-b401-7000-8000-000000080004")
	groupExpenseID     = uuid.MustParse("0195df03-b401-7000-8000-000000080005")
	directExpenseID    = uuid.MustParse("0195df03-b401-7000-8000-000000080006")
	oldestID           = uuid.MustParse("0195df03-b401-7000-8000-000000080007")
	middleID           = uuid.MustParse("0195df03-b401-7000-8000-000000080008")
	newestID           = uuid.MustParse("0195df03-b401-7000-8000-000000080009")
	strangerActivityID = uuid.MustParse("0195df03-b401-7000-8000-00000008000a")
	baseTime           = time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC)
)

func newTestRepository(t *testing.T) (*ActivityRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)

	return NewActivityRepository(queries, repositorydb.NewPgxTransactor(pool)), pool
}

func insertUser(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, name, email, googleSubject string) {
	t.Helper()

	var emailArg any
	if email != "" {
		emailArg = email
	}
	var subjectArg any
	if googleSubject != "" {
		subjectArg = googleSubject
	}
	_, err := pool.Exec(t.Context(), `
		INSERT INTO users (id, email, name, created_at, updated_at)
		VALUES ($1, $2, $3, now(), now())
	`, id, emailArg, name)
	require.NoError(t, err)

	if subjectArg != nil {
		_, err = pool.Exec(t.Context(), `
			INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at)
			VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, now(), now())
		`, id, subjectArg, emailArg)
		require.NoError(t, err)
	}
}

func seedReadFixture(t *testing.T) (*ActivityRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	repository, pool := newTestRepository(t)
	insertUser(t, pool, meID, "Me", "me@example.com", "google-me")
	insertUser(t, pool, friendID, "Friend", "friend@example.com", "google-friend")
	insertUser(t, pool, strangerID, "Stranger", "stranger@example.com", "google-stranger")

	_, err := pool.Exec(t.Context(), `
		INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at)
		VALUES ($1, 'Flat', 'home', 'USD', 'invite-token', $2, now(), now())
	`, groupID, friendID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, now()), ($1, $3, now())", groupID, meID, friendID)
	require.NoError(t, err)

	insertExpense(t, pool, groupExpenseID, &groupID, "Groceries", 1000, friendID)
	insertExpense(t, pool, directExpenseID, nil, "Taxi", 500, friendID)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, 1000)", groupExpenseID, meID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, 400), ($1, $3, 600)", groupExpenseID, meID, friendID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, 500)", directExpenseID, friendID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, 500)", directExpenseID, meID)
	require.NoError(t, err)

	recordActivity(t, repository, domainactivity.NewActivity{
		ID: oldestID, ActorUserID: friendID, Kind: domainactivity.KindExpenseCreated,
		GroupID: groupID, ExpenseID: groupExpenseID,
		Payload:    domainactivity.Payload{ExpenseDescription: "Groceries", Currency: "USD"},
		Recipients: []uuid.UUID{meID}, CreatedAt: baseTime,
	})
	recordActivity(t, repository, domainactivity.NewActivity{
		ID: middleID, ActorUserID: friendID, Kind: domainactivity.KindCommentAdded,
		ExpenseID:  directExpenseID,
		Payload:    domainactivity.Payload{ExpenseDescription: "Taxi", CommentBody: "Split please"},
		Recipients: []uuid.UUID{meID}, CreatedAt: baseTime.Add(time.Minute),
	})
	recordActivity(t, repository, domainactivity.NewActivity{
		ID: newestID, ActorUserID: friendID, Kind: domainactivity.KindGroupUpdated,
		GroupID:    groupID,
		Payload:    domainactivity.Payload{GroupName: "Flat", ChangedFields: []string{"name"}},
		Recipients: []uuid.UUID{meID}, CreatedAt: baseTime.Add(2 * time.Minute),
	})
	recordActivity(t, repository, domainactivity.NewActivity{
		ID: strangerActivityID, ActorUserID: friendID, Kind: domainactivity.KindReminderSent,
		Payload:    domainactivity.Payload{},
		Recipients: []uuid.UUID{strangerID}, CreatedAt: baseTime.Add(3 * time.Minute),
	})

	return repository, pool
}

func insertExpense(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, groupID *uuid.UUID, description string, total int64, creatorID uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(t.Context(), `
		INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'expense', $3, 'general', 'USD', $4, 'exact', $5, $6, $6, now(), now())
	`, id, groupID, description, total, baseTime, creatorID)
	require.NoError(t, err)
}

func recordActivity(t *testing.T, repository *ActivityRepositoryImpl, input domainactivity.NewActivity) {
	t.Helper()

	_, err := repository.Record(t.Context(), input)
	require.NoError(t, err)
}

func TestActivityRepositoryListFeed(t *testing.T) {
	t.Parallel()

	repository, _ := seedReadFixture(t)

	page, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Nil(t, page.NextCursor)
	require.Equal(t, []uuid.UUID{newestID, middleID, oldestID}, feedIDs(page.Items))

	require.Empty(t, cmp.Diff(domainactivity.KindGroupUpdated, page.Items[0].Kind))
	require.Equal(t, "Flat", page.Items[0].GroupName)
	require.Equal(t, int64(0), page.Items[0].MyEffectMinor)

	require.Equal(t, domainactivity.KindCommentAdded, page.Items[1].Kind)
	require.Equal(t, int64(-500), page.Items[1].MyEffectMinor)
	require.Equal(t, "Taxi", page.Items[1].Payload.ExpenseDescription)
	require.Equal(t, "Split please", page.Items[1].Payload.CommentBody)

	require.Equal(t, domainactivity.KindExpenseCreated, page.Items[2].Kind)
	require.Equal(t, int64(600), page.Items[2].MyEffectMinor)
	require.Equal(t, "Friend", page.Items[2].Actor.Name)
	require.False(t, page.Items[2].Read)
}

func TestActivityRepositoryListFeedFromOthers(t *testing.T) {
	t.Parallel()

	repository, pool := seedReadFixture(t)
	ownID := uuid.MustParse("0195df03-b401-7000-8000-00000008000b")
	recordActivity(t, repository, domainactivity.NewActivity{
		ID: ownID, ActorUserID: meID, Kind: domainactivity.KindExpenseCreated,
		GroupID: groupID, ExpenseID: groupExpenseID,
		Payload:    domainactivity.Payload{ExpenseDescription: "Groceries", Currency: "USD"},
		Recipients: []uuid.UUID{friendID}, CreatedAt: baseTime.Add(4 * time.Minute),
	})

	_, err := pool.Exec(t.Context(), "UPDATE activities SET actor_user_id = NULL WHERE id = $1", newestID)
	require.NoError(t, err)

	page, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10, FromOthers: true})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{newestID, middleID, oldestID}, feedIDs(page.Items))

	page, err = repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{ownID, newestID, middleID, oldestID}, feedIDs(page.Items))
}

func TestActivityRepositoryListFeedLiveSubject(t *testing.T) {
	t.Parallel()

	repository, pool := seedReadFixture(t)

	page, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, &domainactivity.SubjectExpense{Currency: "USD", TotalMinor: 1000, Kind: domainexpense.KindExpense}, page.Items[2].SubjectExpense)

	_, err = pool.Exec(t.Context(), "UPDATE expenses SET currency = 'CAD', kind = 'payment', total_minor = 7777 WHERE id = $1", groupExpenseID)
	require.NoError(t, err)

	page, err = repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, &domainactivity.SubjectExpense{Currency: "CAD", TotalMinor: 7777, Kind: domainexpense.KindPayment}, page.Items[2].SubjectExpense)
	require.Equal(t, "USD", page.Items[2].Payload.Currency)
}

func TestActivityRepositoryListFeedSubjectAfterRemoval(t *testing.T) {
	t.Parallel()

	repository, pool := seedReadFixture(t)

	_, err := pool.Exec(t.Context(), "UPDATE activities SET payload = payload || '{\"total_minor\":1000}'::jsonb WHERE id = $1", oldestID)
	require.NoError(t, err)

	page, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, int64(600), page.Items[2].MyEffectMinor)
	require.NotNil(t, page.Items[2].SubjectExpense)

	_, err = pool.Exec(t.Context(), "UPDATE group_members SET removed_at = now() WHERE group_id = $1 AND user_id = $2", groupID, meID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "UPDATE expenses SET currency = 'CAD', total_minor = 7777 WHERE id = $1", groupExpenseID)
	require.NoError(t, err)

	page, err = repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, oldestID, page.Items[2].ID)
	require.Nil(t, page.Items[2].SubjectExpense)
	require.Equal(t, int64(0), page.Items[2].MyEffectMinor)
	require.Equal(t, "USD", page.Items[2].Payload.Currency)
	if page.Items[2].Payload.TotalMinor == nil {
		t.Fatal("recorded payload total is missing")
	}
	require.Equal(t, int64(1000), *page.Items[2].Payload.TotalMinor)
}

func TestActivityRepositoryConversionSubjectIsAbsent(t *testing.T) {
	t.Parallel()

	repository, pool := seedReadFixture(t)
	legID := uuid.MustParse("0195df03-b401-7000-8000-00000008000c")
	activityID := uuid.MustParse("0195df03-b401-7000-8000-00000008000d")
	_, err := pool.Exec(t.Context(), `
		INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, created_by_user_id, updated_by_user_id, created_at, updated_at)
		VALUES ($1, $2, 'conversion', 'Conversion leg', 'general', 'USD', 500, 'equal', $3, $4, $4, now(), now())
	`, legID, groupID, baseTime, friendID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, 500)", legID, meID)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, 500)", legID, friendID)
	require.NoError(t, err)
	recordActivity(t, repository, domainactivity.NewActivity{
		ID: activityID, ActorUserID: friendID, Kind: domainactivity.KindCurrencyConverted,
		GroupID: groupID, ExpenseID: legID,
		Payload:    domainactivity.Payload{Currency: "USD", TotalMinor: int64Ptr(500)},
		Recipients: []uuid.UUID{meID}, CreatedAt: baseTime.Add(5 * time.Minute),
	})

	history, err := repository.ListExpenseHistory(t.Context(), meID, legID)
	require.NoError(t, err)
	require.Len(t, history, 1)
	require.Nil(t, history[0].SubjectExpense)
	require.Equal(t, int64(0), history[0].MyEffectMinor)

	page, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, activityID, page.Items[0].ID)
	require.Nil(t, page.Items[0].SubjectExpense)
	require.Equal(t, int64(0), page.Items[0].MyEffectMinor)
}

func int64Ptr(value int64) *int64 { return &value }

func TestActivityRepositoryListFeedCursor(t *testing.T) {
	t.Parallel()

	repository, _ := seedReadFixture(t)

	first, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 2})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{newestID, middleID}, feedIDs(first.Items))
	require.NotNil(t, first.NextCursor)

	second, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, Limit: 2, Cursor: first.NextCursor})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{oldestID}, feedIDs(second.Items))
	require.Nil(t, second.NextCursor)
}

func TestActivityRepositoryListFeedGroupRequiresMembership(t *testing.T) {
	t.Parallel()

	repository, pool := seedReadFixture(t)

	page, err := repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, GroupID: groupID, Limit: 10})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{newestID, oldestID}, feedIDs(page.Items))

	_, err = pool.Exec(t.Context(), "UPDATE group_members SET removed_at = now() WHERE group_id = $1 AND user_id = $2", groupID, meID)
	require.NoError(t, err)

	page, err = repository.ListFeed(t.Context(), domainactivity.FeedQuery{UserID: meID, GroupID: groupID, Limit: 10})
	require.NoError(t, err)
	require.Empty(t, page.Items)
}

func TestActivityRepositoryUnreadAndMarkRead(t *testing.T) {
	t.Parallel()

	repository, _ := seedReadFixture(t)

	count, err := repository.UnreadCount(t.Context(), meID)
	require.NoError(t, err)
	require.Equal(t, int64(3), count)

	require.NoError(t, repository.MarkRead(t.Context(), meID, []uuid.UUID{middleID}, baseTime.Add(time.Hour)))
	count, err = repository.UnreadCount(t.Context(), meID)
	require.NoError(t, err)
	require.Equal(t, int64(2), count)

	require.NoError(t, repository.MarkRead(t.Context(), meID, nil, baseTime.Add(2*time.Hour)))
	count, err = repository.UnreadCount(t.Context(), meID)
	require.NoError(t, err)
	require.Zero(t, count)
}

func TestActivityRepositoryExpenseAccessAndHistory(t *testing.T) {
	t.Parallel()

	repository, pool := seedReadFixture(t)

	access, err := repository.CanAccessExpense(t.Context(), meID, groupExpenseID)
	require.NoError(t, err)
	require.True(t, access)
	access, err = repository.CanAccessExpense(t.Context(), strangerID, groupExpenseID)
	require.NoError(t, err)
	require.False(t, access)
	access, err = repository.CanAccessExpense(t.Context(), meID, directExpenseID)
	require.NoError(t, err)
	require.True(t, access)
	access, err = repository.CanAccessExpense(t.Context(), strangerID, directExpenseID)
	require.NoError(t, err)
	require.False(t, access)

	history, err := repository.ListExpenseHistory(t.Context(), meID, groupExpenseID)
	require.NoError(t, err)
	require.Len(t, history, 1)
	require.Equal(t, oldestID, history[0].ID)
	require.Equal(t, int64(600), history[0].MyEffectMinor)
	require.Equal(t, "Groceries", history[0].Payload.ExpenseDescription)
	require.False(t, history[0].Read)

	directHistory, err := repository.ListExpenseHistory(t.Context(), meID, directExpenseID)
	require.NoError(t, err)
	require.Len(t, directHistory, 1)
	require.Equal(t, middleID, directHistory[0].ID)

	_, err = pool.Exec(t.Context(), "UPDATE group_members SET removed_at = now() WHERE group_id = $1 AND user_id = $2", groupID, meID)
	require.NoError(t, err)
	access, err = repository.CanAccessExpense(t.Context(), meID, groupExpenseID)
	require.NoError(t, err)
	require.False(t, access)
}

func feedIDs(items []domainactivity.FeedItem) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		ids = append(ids, item.ID)
	}

	return ids
}
