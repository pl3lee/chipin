//go:build integration
// +build integration

package push

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

type fixture struct {
	repository *PushRepositoryImpl
	pool       *pgxpool.Pool
	now        time.Time
	actor      uuid.UUID
	recipient  uuid.UUID
	other      uuid.UUID
	groupID    uuid.UUID
	expenseID  uuid.UUID
}

func newFixture(t *testing.T) fixture {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	fixture := fixture{
		repository: NewPushRepository(queries, repositorydb.NewPgxTransactor(pool)),
		pool:       pool,
		now:        time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC),
		actor:      uuid.MustParse("019d37b8-9101-7aaa-8aaa-000000000001"),
		recipient:  uuid.MustParse("019d37b8-9101-7aaa-8aaa-000000000002"),
		other:      uuid.MustParse("019d37b8-9101-7aaa-8aaa-000000000003"),
		groupID:    uuid.MustParse("019d37b8-9102-7aaa-8aaa-000000000001"),
		expenseID:  uuid.MustParse("019d37b8-9103-7aaa-8aaa-000000000001"),
	}

	for _, person := range []struct {
		id   uuid.UUID
		name string
	}{{fixture.actor, "Sam Chen"}, {fixture.recipient, "Alex Rivera"}, {fixture.other, "Grandma"}} {
		_, err := pool.Exec(t.Context(),
			"INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1,$2,$3,'','USD',$4,$4)",
			person.id, "push-"+person.name+"@example.com", person.name, fixture.now)
		require.NoError(t, err)
	}

	_, err := pool.Exec(t.Context(),
		"INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1,'Flat','home','USD','invite-token',$2,$3,$3)",
		fixture.groupID, fixture.actor, fixture.now)
	require.NoError(t, err)

	_, err = pool.Exec(t.Context(),
		"INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, notes, created_by_user_id, updated_by_user_id, created_at, updated_at) VALUES ($1,$2,'expense','Dinner','dining','USD',8420,'equal',$3,'',$4,$4,$5,$5)",
		fixture.expenseID, fixture.groupID, fixture.now, fixture.actor, fixture.now)
	require.NoError(t, err)

	_, err = pool.Exec(t.Context(),
		"INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1,$2,8420)", fixture.expenseID, fixture.actor)
	require.NoError(t, err)
	for _, share := range []struct {
		id   uuid.UUID
		owed int64
	}{{fixture.actor, 4210}, {fixture.recipient, 4210}} {
		_, shareErr := pool.Exec(t.Context(),
			"INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1,$2,$3)", fixture.expenseID, share.id, share.owed)
		require.NoError(t, shareErr)
	}

	fixture.registerDevice(t, "ExpoPushToken[recipient]", fixture.recipient, domainpush.PlatformIOS)

	return fixture
}

func (f fixture) registerDevice(t *testing.T, token string, userID uuid.UUID, platform domainpush.Platform) {
	t.Helper()

	err := f.repository.UpsertDevice(t.Context(), domainpush.Device{
		UserID: userID, Token: domainpush.Token(token), Platform: platform, UpdatedAt: f.now,
	})
	require.NoError(t, err)
}

func (f fixture) recordExpenseActivity(t *testing.T, activityID uuid.UUID, kind string, createdAt time.Time) {
	t.Helper()

	_, err := f.pool.Exec(t.Context(),
		"INSERT INTO activities (id, actor_user_id, via_agent, kind, group_id, expense_id, payload, created_at) VALUES ($1,$2,false,$3,$4,$5,$6::jsonb,$7)",
		activityID, f.actor, kind, f.groupID, f.expenseID, `{"expense_description":"Dinner","total_minor":8420,"currency":"USD"}`, createdAt)
	require.NoError(t, err)
}

func (f fixture) recordActivity(t *testing.T, activityID uuid.UUID, kind string, payload string, createdAt time.Time) {
	t.Helper()

	_, err := f.pool.Exec(t.Context(),
		"INSERT INTO activities (id, actor_user_id, via_agent, kind, group_id, expense_id, payload, created_at) VALUES ($1,$2,false,$3,$4,$5,$6::jsonb,$7)",
		activityID, f.actor, kind, f.groupID, f.expenseID, payload, createdAt)
	require.NoError(t, err)
}

func (f fixture) addRecipient(t *testing.T, activityID uuid.UUID, userID uuid.UUID, pushState string) {
	t.Helper()

	_, err := f.pool.Exec(t.Context(),
		"INSERT INTO activity_recipients (activity_id, user_id, push_state) VALUES ($1,$2,$3)", activityID, userID, pushState)
	require.NoError(t, err)
}

func (f fixture) addReadRecipient(t *testing.T, activityID uuid.UUID, userID uuid.UUID) {
	t.Helper()

	_, err := f.pool.Exec(t.Context(),
		"INSERT INTO activity_recipients (activity_id, user_id, push_state, read_at) VALUES ($1,$2,'pending',$3)", activityID, userID, f.now)
	require.NoError(t, err)
}

func (f fixture) pushState(t *testing.T, activityID uuid.UUID, userID uuid.UUID) string {
	t.Helper()

	var state string
	require.NoError(t, f.pool.QueryRow(t.Context(),
		"SELECT push_state FROM activity_recipients WHERE activity_id = $1 AND user_id = $2", activityID, userID).Scan(&state))

	return state
}

func TestPushRepositoryDispatchSendsOneDuePush(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000001")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-30*time.Second))
	f.addRecipient(t, activityID, f.recipient, "pending")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Len(t, pushes, 1)
	require.Empty(t, cmp.Diff(domainpush.Decision{
		Title: "Flat",
		Body:  "Sam Chen added Dinner. You owe 42.10 USD.",
		Path:  "/expense/" + f.expenseID.String(),
		Badge: 1,
		Sent:  []uuid.UUID{activityID},
	}, pushes[0].Decision))
	require.Empty(t, cmp.Diff([]domainpush.Token{"ExpoPushToken[recipient]"}, pushes[0].Tokens))
	require.Equal(t, "sent", f.pushState(t, activityID, f.recipient))
}

func TestPushRepositoryDispatchLeavesARowThatIsTooNew(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000002")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-5*time.Second))
	f.addRecipient(t, activityID, f.recipient, "pending")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Empty(t, pushes)
	require.Equal(t, "pending", f.pushState(t, activityID, f.recipient))

	// Twenty seconds after it arrived the same row goes out.
	pushes, err = f.repository.Dispatch(t.Context(), f.now.Add(20*time.Second))
	require.NoError(t, err)
	require.Len(t, pushes, 1)
	require.Empty(t, cmp.Diff([]uuid.UUID{activityID}, pushes[0].Decision.Sent))
	require.Equal(t, "sent", f.pushState(t, activityID, f.recipient))
}

func TestPushRepositoryDispatchSendsAnOldRowWhenNewOnesKeepArriving(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	old := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000003")
	fresh := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000004")
	f.recordExpenseActivity(t, old, "expense_created", f.now.Add(-2*time.Minute))
	f.addRecipient(t, old, f.recipient, "pending")
	f.recordExpenseActivity(t, fresh, "expense_created", f.now.Add(-5*time.Second))
	f.addRecipient(t, fresh, f.recipient, "pending")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Len(t, pushes, 1)
	require.Empty(t, cmp.Diff(domainpush.Decision{
		Title: "ChipIn",
		Body:  "2 updates from Sam Chen",
		Path:  "/activity",
		Badge: 2,
		Sent:  []uuid.UUID{old, fresh},
	}, pushes[0].Decision))
	require.Equal(t, "sent", f.pushState(t, old, f.recipient))
	require.Equal(t, "sent", f.pushState(t, fresh, f.recipient))
}

func TestPushRepositoryDispatchSkipsATurnedOffPreference(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000005")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-30*time.Second))
	f.addRecipient(t, activityID, f.recipient, "pending")

	off := false
	_, err := f.repository.UpdatePreferences(t.Context(), f.recipient, domainpush.PreferencesPatch{Expenses: &off}, f.now)
	require.NoError(t, err)

	pushes, dispatchErr := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, dispatchErr)
	require.Empty(t, pushes)
	require.Equal(t, "skipped", f.pushState(t, activityID, f.recipient))
}

func TestPushRepositoryDispatchSkipsARowTheRecipientAlreadyRead(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000009")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-30*time.Second))
	f.addReadRecipient(t, activityID, f.recipient)

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Empty(t, pushes)
	require.Equal(t, "skipped", f.pushState(t, activityID, f.recipient))
}

func TestPushRepositoryDispatchSkipsACommentFromABlockedPerson(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000011")
	f.recordActivity(t, activityID, "comment_added", `{"expense_description":"Dinner","comment_id":"019d37b8-9104-7aaa-8aaa-000000000012"}`, f.now.Add(-30*time.Second))
	f.addRecipient(t, activityID, f.recipient, "pending")
	_, err := f.pool.Exec(t.Context(), "INSERT INTO blocks (blocker_id, blocked_id) VALUES ($1, $2)", f.recipient, f.actor)
	require.NoError(t, err)

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Empty(t, pushes)
	require.Equal(t, "skipped", f.pushState(t, activityID, f.recipient))
}

func TestPushRepositoryDispatchSkipsAnUnreadableRowAndSendsTheOthers(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	f.registerDevice(t, "ExpoPushToken[other]", f.other, domainpush.PlatformIOS)

	unreadable := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000010")
	f.recordActivity(t, unreadable, "expense_created", `{"total_minor":"oops"}`, f.now.Add(-30*time.Second))
	f.addRecipient(t, unreadable, f.recipient, "pending")

	readable := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000011")
	f.recordActivity(t, readable, "member_added",
		`{"group_name":"Flat","subject_person_id":"`+f.other.String()+`"}`, f.now.Add(-30*time.Second))
	f.addRecipient(t, readable, f.other, "pending")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Len(t, pushes, 1)
	require.Empty(t, cmp.Diff(domainpush.Push{
		Decision: domainpush.Decision{
			Title: "Flat",
			Body:  "Sam Chen added you to Flat.",
			Path:  "/group/" + f.groupID.String(),
			Badge: 1,
			Sent:  []uuid.UUID{readable},
		},
		Tokens: []domainpush.Token{"ExpoPushToken[other]"},
	}, pushes[0]))
	require.Equal(t, "sent", f.pushState(t, readable, f.other))
	require.Equal(t, "skipped", f.pushState(t, unreadable, f.recipient))
}

func TestPushRepositoryDispatchSkipsAStaleRow(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000006")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-2*time.Hour))
	f.addRecipient(t, activityID, f.recipient, "pending")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Empty(t, pushes)
	require.Equal(t, "skipped", f.pushState(t, activityID, f.recipient))
}

func TestPushRepositoryDispatchLeavesRowsThatNeverPushAlone(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000007")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-30*time.Second))
	f.addRecipient(t, activityID, f.actor, "none")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Empty(t, pushes)
	require.Equal(t, "none", f.pushState(t, activityID, f.actor))
}

func TestPushRepositoryDispatchSendsNothingWithoutADevice(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	activityID := uuid.MustParse("019d37b8-9104-7aaa-8aaa-000000000008")
	f.recordExpenseActivity(t, activityID, "expense_created", f.now.Add(-30*time.Second))
	f.addRecipient(t, activityID, f.other, "pending")

	pushes, err := f.repository.Dispatch(t.Context(), f.now)
	require.NoError(t, err)
	require.Empty(t, pushes)
	require.Equal(t, "skipped", f.pushState(t, activityID, f.other))
}

func TestPushRepositoryUpsertDeviceMovesATokenToTheNewPerson(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	f.registerDevice(t, "ExpoPushToken[shared]", f.other, domainpush.PlatformIOS)
	f.registerDevice(t, "ExpoPushToken[shared]", f.actor, domainpush.PlatformAndroid)

	var owner uuid.UUID
	var platform string
	require.NoError(t, f.pool.QueryRow(t.Context(),
		"SELECT user_id, platform FROM push_devices WHERE token = 'ExpoPushToken[shared]'").Scan(&owner, &platform))
	require.Equal(t, f.actor, owner)
	require.Equal(t, "android", platform)
}

func TestPushRepositoryDeleteDeviceOnlyRemovesTheCallersToken(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	err := f.repository.DeleteDevice(t.Context(), f.recipient, "ExpoPushToken[recipient]")
	require.NoError(t, err)

	var devices int
	require.NoError(t, f.pool.QueryRow(t.Context(), "SELECT count(*) FROM push_devices WHERE user_id = $1", f.recipient).Scan(&devices))
	require.Zero(t, devices)

	// Deleting another person's token leaves it alone.
	f.registerDevice(t, "ExpoPushToken[shared]", f.recipient, domainpush.PlatformIOS)
	deleteErr := f.repository.DeleteDevice(t.Context(), f.other, "ExpoPushToken[shared]")
	require.NoError(t, deleteErr)
	require.NoError(t, f.pool.QueryRow(t.Context(), "SELECT count(*) FROM push_devices WHERE user_id = $1", f.recipient).Scan(&devices))
	require.Equal(t, 1, devices)
}

func TestPushRepositoryPreferencesDefaultOnAndPatchOneAtATime(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	preferences, err := f.repository.Preferences(t.Context(), f.recipient)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainpush.Preferences{Expenses: true, Payments: true, Comments: true}, preferences))

	off := false
	updated, err := f.repository.UpdatePreferences(t.Context(), f.recipient, domainpush.PreferencesPatch{Payments: &off}, f.now)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainpush.Preferences{Expenses: true, Comments: true}, updated))

	stored, err := f.repository.Preferences(t.Context(), f.recipient)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainpush.Preferences{Expenses: true, Comments: true}, stored))
}

func TestPushRepositoryPreferencesOfAMissingPerson(t *testing.T) {
	t.Parallel()

	f := newFixture(t)

	_, err := f.repository.Preferences(context.Background(), uuid.MustParse("019d37b8-9105-7aaa-8aaa-00000000000f"))
	require.ErrorIs(t, err, domainpush.ErrUserNotFound)
}
