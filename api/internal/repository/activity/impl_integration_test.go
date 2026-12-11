//go:build integration
// +build integration

package activity

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var errRollback = errors.New("roll back")

type testFixtures struct {
	actor       uuid.UUID
	payer       uuid.UUID
	participant uuid.UUID
	groupID     uuid.UUID
	expenseID   uuid.UUID
	now         time.Time
}

func newActivityTest(t *testing.T) (*ActivityRepositoryImpl, *sqlc.Queries, *pgxpool.Pool, testFixtures) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	fixtures := testFixtures{
		actor:       uuid.MustParse("019d37b8-9001-7aaa-8aaa-000000000001"),
		payer:       uuid.MustParse("019d37b8-9001-7aaa-8aaa-000000000002"),
		participant: uuid.MustParse("019d37b8-9001-7aaa-8aaa-000000000003"),
		groupID:     uuid.MustParse("019d37b8-9002-7aaa-8aaa-000000000001"),
		expenseID:   uuid.MustParse("019d37b8-9003-7aaa-8aaa-000000000001"),
		now:         time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC),
	}

	for index, userID := range []uuid.UUID{fixtures.actor, fixtures.payer, fixtures.participant} {
		suffix := string(rune('a' + index))
		_, err := pool.Exec(t.Context(), "INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1,$2,$3,'','USD',$4,$4)",
			userID, "activity-"+suffix+"@example.com", "Activity User", fixtures.now)
		require.NoError(t, err)
		_, err = pool.Exec(t.Context(), "INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, $4, $4)",
			userID, "test:activity-"+suffix+"@example.com", "activity-"+suffix+"@example.com", fixtures.now)
		require.NoError(t, err)
	}

	_, err := pool.Exec(t.Context(), "INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1,'Trip','trip','USD','invite-token',$2,$3,$3)",
		fixtures.groupID, fixtures.actor, fixtures.now)
	require.NoError(t, err)
	_, err = pool.Exec(t.Context(), "INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, expense_date, notes, created_by_user_id, updated_by_user_id, created_at, updated_at) VALUES ($1,$2,'expense','Dinner','dining','USD',8420,'equal',$3,'',$4,$4,$5,$5)",
		fixtures.expenseID, fixtures.groupID, fixtures.now, fixtures.actor, fixtures.now)
	require.NoError(t, err)

	return NewActivityRepository(queries, repositorydb.NewPgxTransactor(pool)), queries, pool, fixtures
}

func TestActivityRepositoryRecord(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	repository, _, pool, fixtures := newActivityTest(t)
	activityID := uuid.MustParse("019d37b8-9004-7aaa-8aaa-000000000001")
	totalMinor := int64(8420)

	recorded, err := repository.Record(ctx, domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: fixtures.actor,
		ViaAgent:    true,
		Kind:        domainactivity.KindExpenseCreated,
		GroupID:     fixtures.groupID,
		ExpenseID:   fixtures.expenseID,
		Payload: domainactivity.Payload{
			ExpenseDescription: "Dinner",
			TotalMinor:         &totalMinor,
			Currency:           "USD",
			GroupName:          "Trip",
		},
		Recipients: []uuid.UUID{fixtures.payer, fixtures.participant},
		CreatedAt:  fixtures.now,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainactivity.Activity{
		ID:          activityID,
		ActorUserID: fixtures.actor,
		ViaAgent:    true,
		Kind:        domainactivity.KindExpenseCreated,
		GroupID:     fixtures.groupID,
		ExpenseID:   fixtures.expenseID,
		Payload: domainactivity.Payload{
			ExpenseDescription: "Dinner",
			TotalMinor:         &totalMinor,
			Currency:           "USD",
			GroupName:          "Trip",
		},
		CreatedAt: fixtures.now,
	}, recorded))

	type recipientRow struct {
		UserID uuid.UUID
		ReadAt *time.Time
	}
	rows, err := pool.Query(ctx, "SELECT user_id, read_at FROM activity_recipients WHERE activity_id = $1 ORDER BY user_id", activityID)
	require.NoError(t, err)
	defer rows.Close()

	var recipients []recipientRow
	for rows.Next() {
		var userID pgtype.UUID
		var readAt pgtype.Timestamptz
		require.NoError(t, rows.Scan(&userID, &readAt))

		row := recipientRow{UserID: uuid.UUID(userID.Bytes)}
		if readAt.Valid {
			row.ReadAt = &readAt.Time
		}
		recipients = append(recipients, row)
	}
	require.NoError(t, rows.Err())

	readAt := fixtures.now
	require.Empty(t, cmp.Diff([]recipientRow{
		{UserID: fixtures.actor, ReadAt: &readAt},
		{UserID: fixtures.payer},
		{UserID: fixtures.participant},
	}, recipients))
}

func TestActivityRepositoryRecordLeavesAPendingPushForEveryOtherRecipient(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	repository, _, pool, fixtures := newActivityTest(t)
	activityID := uuid.MustParse("019d37b8-9004-7aaa-8aaa-000000000009")

	_, err := repository.Record(ctx, domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: fixtures.actor,
		Kind:        domainactivity.KindExpenseCreated,
		GroupID:     fixtures.groupID,
		ExpenseID:   fixtures.expenseID,
		Recipients:  []uuid.UUID{fixtures.payer, fixtures.participant},
		CreatedAt:   fixtures.now,
	})
	require.NoError(t, err)

	type pushRow struct {
		UserID    uuid.UUID
		PushState string
	}
	rows, err := pool.Query(ctx, "SELECT user_id, push_state FROM activity_recipients WHERE activity_id = $1 ORDER BY user_id", activityID)
	require.NoError(t, err)
	defer rows.Close()

	var pushStates []pushRow
	for rows.Next() {
		var userID pgtype.UUID
		var pushState string
		require.NoError(t, rows.Scan(&userID, &pushState))
		pushStates = append(pushStates, pushRow{UserID: uuid.UUID(userID.Bytes), PushState: pushState})
	}
	require.NoError(t, rows.Err())

	require.Empty(t, cmp.Diff([]pushRow{
		{UserID: fixtures.actor, PushState: "none"},
		{UserID: fixtures.payer, PushState: "pending"},
		{UserID: fixtures.participant, PushState: "pending"},
	}, pushStates))
}

func TestActivityRepositoryRecordTxRollsBackWithTheCaller(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	repository, queries, pool, fixtures := newActivityTest(t)
	activityID := uuid.MustParse("019d37b8-9004-7aaa-8aaa-000000000002")

	err := repository.transactor.InTx(ctx, queries, func(txQueries *sqlc.Queries) error {
		_, recordErr := repository.RecordTx(ctx, txQueries, domainactivity.NewActivity{
			ID:          activityID,
			ActorUserID: fixtures.actor,
			Kind:        domainactivity.KindReminderSent,
			GroupID:     fixtures.groupID,
			Recipients:  []uuid.UUID{fixtures.payer},
			CreatedAt:   fixtures.now,
		})
		if recordErr != nil {
			return recordErr
		}

		return errRollback
	})
	require.ErrorIs(t, err, errRollback)

	var count int
	require.NoError(t, pool.QueryRow(ctx, "SELECT count(*) FROM activities WHERE id = $1", activityID).Scan(&count))
	require.Zero(t, count)
}

func TestActivityRepositoryRecordValidation(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	repository, _, _, fixtures := newActivityTest(t)

	_, err := repository.Record(ctx, domainactivity.NewActivity{
		ID:          uuid.New(),
		ActorUserID: fixtures.actor,
		Kind:        domainactivity.Kind("expense_archived"),
		Recipients:  []uuid.UUID{fixtures.payer},
		CreatedAt:   fixtures.now,
	})
	require.ErrorIs(t, err, domainactivity.ErrInvalidKind)

	_, err = repository.Record(ctx, domainactivity.NewActivity{
		ID:        uuid.New(),
		Kind:      domainactivity.KindExpenseCreated,
		CreatedAt: fixtures.now,
	})
	require.ErrorIs(t, err, domainactivity.ErrNoRecipients)
}
