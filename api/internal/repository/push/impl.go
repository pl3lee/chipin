package push

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

const (
	maxUsersPerPass     = 100
	maxStaleRowsPerPass = 100
)

type PushRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewPushRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *PushRepositoryImpl {
	return &PushRepositoryImpl{queries: queries, transactor: transactor}
}

func (r *PushRepositoryImpl) UpsertDevice(ctx context.Context, device domainpush.Device) error {
	if err := r.queries.UpsertPushDevice(ctx, sqlc.UpsertPushDeviceParams{
		Token:    string(device.Token),
		UserID:   pgtypeUUID(device.UserID),
		Platform: string(device.Platform),
		Now:      pgtypeTimestamptz(device.UpdatedAt),
	}); err != nil {
		return fmt.Errorf("register push device: %w", err)
	}

	return nil
}

func (r *PushRepositoryImpl) DeleteDevice(ctx context.Context, userID uuid.UUID, token domainpush.Token) error {
	if err := r.queries.DeletePushDevice(ctx, sqlc.DeletePushDeviceParams{
		Token:  string(token),
		UserID: pgtypeUUID(userID),
	}); err != nil {
		return fmt.Errorf("delete push device: %w", err)
	}

	return nil
}

func (r *PushRepositoryImpl) DeleteDevices(ctx context.Context, tokens []domainpush.Token) error {
	if len(tokens) == 0 {
		return nil
	}

	values := make([]string, 0, len(tokens))
	for _, token := range tokens {
		values = append(values, string(token))
	}
	if err := r.queries.DeletePushDevices(ctx, values); err != nil {
		return fmt.Errorf("delete push devices: %w", err)
	}

	return nil
}

func (r *PushRepositoryImpl) Preferences(ctx context.Context, userID uuid.UUID) (domainpush.Preferences, error) {
	return r.preferences(ctx, r.queries, userID)
}

func (r *PushRepositoryImpl) UpdatePreferences(ctx context.Context, userID uuid.UUID, patch domainpush.PreferencesPatch, now time.Time) (domainpush.Preferences, error) {
	row, err := r.queries.UpdatePushPreferences(ctx, sqlc.UpdatePushPreferencesParams{
		Expenses: pgtypeBool(patch.Expenses),
		Payments: pgtypeBool(patch.Payments),
		Comments: pgtypeBool(patch.Comments),
		Now:      pgtypeTimestamptz(now),
		UserID:   pgtypeUUID(userID),
	})
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainpush.Preferences{}, domainpush.ErrUserNotFound
		}

		return domainpush.Preferences{}, fmt.Errorf("update push preferences: %w", err)
	}

	return domainpush.Preferences{Expenses: row.PushExpenses, Payments: row.PushPayments, Comments: row.PushComments}, nil
}

func toPreferences(row sqlc.GetPushPreferencesRow) domainpush.Preferences {
	return domainpush.Preferences{Expenses: row.PushExpenses, Payments: row.PushPayments, Comments: row.PushComments}
}

// Dispatch decides every due person's pending rows in a transaction of their
// own, under a lock that keeps one person's batch whole across API processes,
// and records each row as sent or skipped before it commits. The pushes it
// returns go out after the commit.
func (r *PushRepositoryImpl) Dispatch(ctx context.Context, now time.Time) ([]domainpush.Push, error) {
	skipped, err := r.queries.SkipStalePushRows(ctx, sqlc.SkipStalePushRowsParams{
		OlderThan: pgtypeTimestamptz(now.Add(-domainpush.StaleAfter)),
		BatchSize: maxStaleRowsPerPass,
	})
	if err != nil {
		return nil, fmt.Errorf("skip stale push rows: %w", err)
	}
	if skipped > 0 {
		slog.InfoContext(ctx, "skipped stale push rows", "count", skipped)
	}

	userIDs, err := r.queries.ListDuePushUsers(ctx, sqlc.ListDuePushUsersParams{
		NewestBefore: pgtypeTimestamptz(now.Add(-domainpush.BatchDelay)),
		OldestBefore: pgtypeTimestamptz(now.Add(-domainpush.BatchWindow)),
		BatchSize:    maxUsersPerPass,
	})
	if err != nil {
		return nil, fmt.Errorf("list due push users: %w", err)
	}

	pushes := make([]domainpush.Push, 0, len(userIDs))
	for _, userID := range userIDs {
		push, ready, dispatchErr := r.dispatchUser(ctx, uuidFromPgtype(userID), now)
		if dispatchErr != nil {
			slog.ErrorContext(ctx, "dispatch push notifications for a person", "error", dispatchErr, "user_id", uuidFromPgtype(userID))
			continue
		}
		if ready {
			pushes = append(pushes, push)
		}
	}

	return pushes, nil
}

func (r *PushRepositoryImpl) dispatchUser(ctx context.Context, userID uuid.UUID, now time.Time) (domainpush.Push, bool, error) {
	var push domainpush.Push
	var ready bool

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		locked, err := queries.TryLockPushUser(ctx, userID.String())
		if err != nil {
			return fmt.Errorf("lock push user: %w", err)
		}
		if !locked {
			return nil
		}

		push, ready, err = r.decidePendingRows(ctx, queries, userID, now)
		return err
	})
	if txErr != nil {
		return domainpush.Push{}, false, txErr
	}

	return push, ready, nil
}

func (r *PushRepositoryImpl) decidePendingRows(ctx context.Context, queries *sqlc.Queries, userID uuid.UUID, now time.Time) (domainpush.Push, bool, error) {
	rows, err := queries.LockPendingPushRows(ctx, pgtypeUUID(userID))
	if err != nil {
		return domainpush.Push{}, false, fmt.Errorf("lock pending push rows: %w", err)
	}
	if len(rows) == 0 {
		return domainpush.Push{}, false, nil
	}

	pending := make([]domainpush.PendingRow, 0, len(rows))
	unreadable := make([]uuid.UUID, 0)
	blockedComments := make([]uuid.UUID, 0)
	for _, row := range rows {
		if row.RecipientBlockedActor.Bool {
			blockedComments = append(blockedComments, uuidFromPgtype(row.ActivityID))
			continue
		}
		pendingRow, mapErr := toPendingRow(row)
		if mapErr != nil {
			slog.ErrorContext(ctx, "skip a push row that cannot be read", "error", mapErr, "user_id", userID, "activity_id", uuidFromPgtype(row.ActivityID))
			unreadable = append(unreadable, uuidFromPgtype(row.ActivityID))
			continue
		}
		pending = append(pending, pendingRow)
	}
	if err := markRows(ctx, queries, userID, unreadable, "skipped"); err != nil {
		return domainpush.Push{}, false, err
	}
	if err := markRows(ctx, queries, userID, blockedComments, "skipped"); err != nil {
		return domainpush.Push{}, false, err
	}
	if len(pending) == 0 || !domainpush.Due(pending, now) {
		return domainpush.Push{}, false, nil
	}

	devices, err := queries.ListPushDevicesForUser(ctx, pgtypeUUID(userID))
	if err != nil {
		return domainpush.Push{}, false, fmt.Errorf("list push devices: %w", err)
	}

	activityIDs := make([]uuid.UUID, 0, len(pending))
	for _, row := range pending {
		activityIDs = append(activityIDs, row.ActivityID)
	}
	if len(devices) == 0 {
		return domainpush.Push{}, false, markRows(ctx, queries, userID, activityIDs, "skipped")
	}

	preferences, err := r.preferences(ctx, queries, userID)
	if err != nil {
		return domainpush.Push{}, false, err
	}
	unreadCount, err := queries.CountUnreadActivities(ctx, pgtypeUUID(userID))
	if err != nil {
		return domainpush.Push{}, false, fmt.Errorf("count unread activity: %w", err)
	}

	decision := domainpush.Decide(domainpush.Batch{
		UserID:      userID,
		Preferences: preferences,
		UnreadCount: unreadCount,
		Rows:        pending,
	}, now)
	if !decision.Pushes() {
		return domainpush.Push{}, false, markRows(ctx, queries, userID, activityIDs, "skipped")
	}

	if err := markRows(ctx, queries, userID, decision.Sent, "sent"); err != nil {
		return domainpush.Push{}, false, err
	}
	if err := markRows(ctx, queries, userID, remaining(activityIDs, decision.Sent), "skipped"); err != nil {
		return domainpush.Push{}, false, err
	}

	tokens := make([]domainpush.Token, 0, len(devices))
	for _, device := range devices {
		tokens = append(tokens, domainpush.Token(device.Token))
	}

	return domainpush.Push{Decision: decision, Tokens: tokens}, true, nil
}

func (r *PushRepositoryImpl) preferences(ctx context.Context, queries *sqlc.Queries, userID uuid.UUID) (domainpush.Preferences, error) {
	row, err := queries.GetPushPreferences(ctx, pgtypeUUID(userID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domainpush.Preferences{}, domainpush.ErrUserNotFound
		}

		return domainpush.Preferences{}, fmt.Errorf("get push preferences: %w", err)
	}

	return toPreferences(row), nil
}

func markRows(ctx context.Context, queries *sqlc.Queries, userID uuid.UUID, activityIDs []uuid.UUID, pushState string) error {
	if len(activityIDs) == 0 {
		return nil
	}

	values := make([]pgtype.UUID, 0, len(activityIDs))
	for _, activityID := range activityIDs {
		values = append(values, pgtypeUUID(activityID))
	}

	if err := queries.MarkPushRows(ctx, sqlc.MarkPushRowsParams{
		PushState:   pushState,
		UserID:      pgtypeUUID(userID),
		ActivityIds: values,
	}); err != nil {
		return fmt.Errorf("mark push rows %s: %w", pushState, err)
	}

	return nil
}

func remaining(all []uuid.UUID, chosen []uuid.UUID) []uuid.UUID {
	chosenSet := make(map[uuid.UUID]struct{}, len(chosen))
	for _, activityID := range chosen {
		chosenSet[activityID] = struct{}{}
	}

	rest := make([]uuid.UUID, 0, len(all))
	for _, activityID := range all {
		if _, ok := chosenSet[activityID]; ok {
			continue
		}
		rest = append(rest, activityID)
	}

	return rest
}

func toPendingRow(row sqlc.LockPendingPushRowsRow) (domainpush.PendingRow, error) {
	payload, err := unmarshalPayload(row.Payload)
	if err != nil {
		return domainpush.PendingRow{}, err
	}

	return domainpush.PendingRow{
		ActivityID: uuidFromPgtype(row.ActivityID),
		Kind:       domainactivity.Kind(row.Kind),
		ViaAgent:   row.ViaAgent,
		ActorID:    uuidFromPgtype(row.ActorUserID),
		ActorName:  row.ActorName,
		GroupID:    uuidFromPgtype(row.GroupID),
		GroupName:  row.GroupName,
		Expense: domainpush.ExpenseContext{
			ID:           uuidFromPgtype(row.ExpenseID),
			Description:  row.ExpenseDescription,
			TotalMinor:   row.ExpenseTotalMinor,
			Currency:     money.Currency(row.ExpenseCurrency),
			PaidMinor:    int64FromPgtype(row.PaidMinor),
			OwedMinor:    int64FromPgtype(row.OwedMinor),
			PayerID:      uuidFromPgtype(row.PaymentPayerID),
			PayerName:    row.PaymentPayerName,
			ReceiverID:   uuidFromPgtype(row.PaymentReceiverID),
			ReceiverName: row.PaymentReceiverName,
		},
		Payload:   payload,
		Read:      row.ReadAt.Valid,
		CreatedAt: timeFromPgtype(row.CreatedAt),
	}, nil
}

func unmarshalPayload(value []byte) (domainactivity.Payload, error) {
	var payload domainactivity.Payload
	if len(value) == 0 {
		return payload, nil
	}
	if err := json.Unmarshal(value, &payload); err != nil {
		return domainactivity.Payload{}, fmt.Errorf("unmarshal activity payload: %w", err)
	}

	return payload, nil
}
