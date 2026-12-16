//go:build integration
// +build integration

package ledgerentries

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var (
	meID          = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID         = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	cyID          = uuid.MustParse("0195df03-b401-7000-8000-000000010003")
	deeID         = uuid.MustParse("0195df03-b401-7000-8000-000000010004")
	flatID        = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	lisbonID      = uuid.MustParse("0195df03-b401-7000-8000-000000020002")
	otherID       = uuid.MustParse("0195df03-b401-7000-8000-000000020003")
	flatExpID     = uuid.MustParse("0195df03-b401-7000-8000-000000030001")
	lisbonExpID   = uuid.MustParse("0195df03-b401-7000-8000-000000030002")
	directExpID   = uuid.MustParse("0195df03-b401-7000-8000-000000030003")
	paymentID     = uuid.MustParse("0195df03-b401-7000-8000-000000030004")
	deletedID     = uuid.MustParse("0195df03-b401-7000-8000-000000030005")
	otherExpID    = uuid.MustParse("0195df03-b401-7000-8000-000000030006")
	otherDirectID = uuid.MustParse("0195df03-b401-7000-8000-000000030007")
	scheduleID    = uuid.MustParse("0195df03-b401-7000-8000-000000040001")
	itemOneID     = uuid.MustParse("0195df03-b401-7000-8000-000000050001")
	itemTwoID     = uuid.MustParse("0195df03-b401-7000-8000-000000050002")
	createdAt     = time.Date(2026, 11, 19, 10, 0, 0, 0, time.UTC)
	updatedAt     = time.Date(2026, 11, 19, 11, 0, 0, 0, time.UTC)
)

func newTestRepository(t *testing.T) (*LedgerEntryRepositoryImpl, *pgxpool.Pool) {
	t.Helper()

	pool := testpostgres.NewPool(t)
	ctx := context.Background()

	users := []struct {
		id    uuid.UUID
		email string
		name  string
	}{
		{meID, "me@example.com", "Alex"},
		{beaID, "bea@example.com", "Bea"},
		{cyID, "cy@example.com", "Cy"},
		{deeID, "dee@example.com", "Dee"},
	}
	for _, user := range users {
		_, err := pool.Exec(ctx,
			"INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1, $2, $3, $4, 'USD', $5, $5)",
			user.id, user.email, user.name, "", createdAt)
		require.NoError(t, err)
		_, err = pool.Exec(ctx,
			"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, $4, $4)",
			user.id, "google:"+user.email, user.email, createdAt)
		require.NoError(t, err)
	}

	groups := []struct {
		id       uuid.UUID
		name     string
		currency string
		simplify bool
		token    string
	}{
		{flatID, "Flat", "USD", true, "flat-token"},
		{lisbonID, "Lisbon", "EUR", false, "lisbon-token"},
		{otherID, "Other", "USD", true, "other-token"},
	}
	for _, group := range groups {
		_, err := pool.Exec(ctx,
			"INSERT INTO groups (id, name, kind, default_currency, simplify_debts, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1, $2, 'home', $3, $4, $5, $6, $7, $7)",
			group.id, group.name, group.currency, group.simplify, group.token, meID, createdAt)
		require.NoError(t, err)
	}

	memberships := []struct {
		groupID uuid.UUID
		userID  uuid.UUID
	}{
		{flatID, meID}, {flatID, beaID},
		{lisbonID, meID}, {lisbonID, cyID},
		{otherID, beaID}, {otherID, cyID},
	}
	for _, membership := range memberships {
		_, err := pool.Exec(ctx, "INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3)",
			membership.groupID, membership.userID, createdAt)
		require.NoError(t, err)
	}

	friendships := [][2]uuid.UUID{{meID, beaID}, {meID, cyID}, {meID, deeID}}
	for _, friendship := range friendships {
		_, err := pool.Exec(ctx, "INSERT INTO friendships (user_low_id, user_high_id, created_at) VALUES ($1, $2, $3)",
			friendship[0], friendship[1], createdAt)
		require.NoError(t, err)
	}

	type expense struct {
		id       uuid.UUID
		groupID  *uuid.UUID
		kind     string
		category string
		total    int64
		method   string
		date     time.Time
		receipt  *string
		schedule *uuid.UUID
		deleted  *time.Time
	}
	receipt := "receipts/abc.pdf"
	deletedAt := updatedAt
	expenses := []expense{
		{id: flatExpID, groupID: &flatID, kind: "expense", category: "dining", total: 10000, method: "itemized", date: time.Date(2026, 11, 3, 0, 0, 0, 0, time.UTC), receipt: &receipt},
		{id: lisbonExpID, groupID: &lisbonID, kind: "expense", category: "lodging", total: 6000, method: "equal", date: time.Date(2026, 11, 4, 0, 0, 0, 0, time.UTC)},
		{id: directExpID, kind: "expense", category: "general", total: 3000, method: "equal", date: time.Date(2026, 11, 5, 0, 0, 0, 0, time.UTC)},
		{id: paymentID, groupID: &flatID, kind: "payment", category: "payment", total: 2000, method: "exact", date: time.Date(2026, 11, 6, 0, 0, 0, 0, time.UTC)},
		{id: deletedID, groupID: &flatID, kind: "expense", category: "general", total: 1000, method: "equal", date: time.Date(2026, 11, 7, 0, 0, 0, 0, time.UTC), deleted: &deletedAt},
		{id: otherExpID, groupID: &otherID, kind: "expense", category: "general", total: 2000, method: "equal", date: time.Date(2026, 11, 8, 0, 0, 0, 0, time.UTC)},
		{id: otherDirectID, kind: "expense", category: "general", total: 500, method: "equal", date: time.Date(2026, 11, 9, 0, 0, 0, 0, time.UTC)},
	}
	for _, item := range expenses {
		_, err := pool.Exec(ctx,
			"INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, extras_minor, expense_date, notes, receipt_path, receipt_content_type, recurring_schedule_id, created_by_user_id, updated_by_user_id, created_at, updated_at, deleted_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 0, $9, '', $10, $11, $12, $13, $13, $14, $15, $16)",
			item.id, item.groupID, item.kind, "Fixture "+item.kind, item.category, currencyFor(item.groupID), item.total, item.method, item.date,
			item.receipt, contentTypeFor(item.receipt), item.schedule, meID, createdAt, updatedAt, item.deleted)
		require.NoError(t, err)
	}

	_, err := pool.Exec(ctx,
		"INSERT INTO recurring_schedules (id, template_expense_id, frequency, next_date, created_by_user_id, created_at) VALUES ($1, $2, 'weekly', $3, $4, $5)",
		scheduleID, lisbonExpID, time.Date(2026, 11, 11, 0, 0, 0, 0, time.UTC), meID, createdAt)
	require.NoError(t, err)
	_, err = pool.Exec(ctx, "UPDATE expenses SET recurring_schedule_id = $1 WHERE id = $2", scheduleID, lisbonExpID)
	require.NoError(t, err)

	payers := []struct {
		expenseID uuid.UUID
		userID    uuid.UUID
		amount    int64
	}{
		{flatExpID, meID, 10000},
		{lisbonExpID, meID, 6000},
		{directExpID, beaID, 3000},
		{paymentID, beaID, 2000},
		{deletedID, meID, 1000},
		{otherExpID, beaID, 2000},
		{otherDirectID, beaID, 500},
	}
	for _, item := range payers {
		_, err := pool.Exec(ctx, "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, $3)", item.expenseID, item.userID, item.amount)
		require.NoError(t, err)
	}

	shares := []struct {
		expenseID  uuid.UUID
		userID     uuid.UUID
		owed       int64
		inputValue *string
	}{
		{flatExpID, meID, 5000, stringPtr("33.333300")},
		{flatExpID, beaID, 5000, stringPtr("66.666700")},
		{lisbonExpID, meID, 2000, nil},
		{lisbonExpID, cyID, 4000, nil},
		{directExpID, meID, 3000, nil},
		{paymentID, meID, 2000, nil},
		{deletedID, beaID, 1000, nil},
		{otherExpID, cyID, 2000, nil},
		{otherDirectID, cyID, 500, nil},
	}
	for _, item := range shares {
		_, err := pool.Exec(ctx, "INSERT INTO expense_shares (expense_id, user_id, owed_minor, input_value) VALUES ($1, $2, $3, $4)", item.expenseID, item.userID, item.owed, item.inputValue)
		require.NoError(t, err)
	}

	_, err = pool.Exec(ctx, "INSERT INTO expense_items (id, expense_id, position, name, amount_minor) VALUES ($1, $2, 0, 'Pasta', 4000), ($3, $2, 1, 'Wine', 6000)", itemOneID, flatExpID, itemTwoID)
	require.NoError(t, err)
	_, err = pool.Exec(ctx, "INSERT INTO expense_item_assignees (item_id, user_id) VALUES ($1, $2), ($1, $3), ($4, $2)", itemOneID, meID, beaID, itemTwoID)
	require.NoError(t, err)

	_, err = pool.Exec(ctx, "INSERT INTO expense_comments (id, expense_id, user_id, body, created_at) VALUES ($1, $2, $3, 'First', $4)", uuid.MustParse("0195df03-b401-7000-8000-000000060001"), flatExpID, beaID, createdAt)
	require.NoError(t, err)
	_, err = pool.Exec(ctx, "INSERT INTO expense_comments (id, expense_id, user_id, body, created_at, deleted_at) VALUES ($1, $2, $3, 'Gone', $4, $4)", uuid.MustParse("0195df03-b401-7000-8000-000000060002"), flatExpID, beaID, createdAt)
	require.NoError(t, err)

	return NewLedgerEntryRepository(sqlc.New(pool)), pool
}

func currencyFor(groupID *uuid.UUID) string {
	if groupID != nil && *groupID == lisbonID {
		return "EUR"
	}
	return "USD"
}

func contentTypeFor(receipt *string) *string {
	if receipt == nil {
		return nil
	}
	contentType := "application/pdf"
	return &contentType
}

func stringPtr(value string) *string {
	return &value
}

func TestListEntriesByGroup(t *testing.T) {
	t.Parallel()

	repo, _ := newTestRepository(t)
	entries, err := repo.ListEntriesByGroup(context.Background(), flatID)
	require.NoError(t, err)

	expected := []domainbalance.Entry{
		{
			ID: flatExpID, GroupID: flatID, Kind: domainexpense.KindExpense, Category: category.Dining,
			Currency: "USD", Date: time.Date(2026, 11, 3, 0, 0, 0, 0, time.UTC),
			Payers: []split.Payer{{PersonID: split.PersonID(meID.String()), PaidMinor: 10000}},
			Shares: []split.Share{
				{PersonID: split.PersonID(meID.String()), OwedMinor: 5000},
				{PersonID: split.PersonID(beaID.String()), OwedMinor: 5000},
			},
		},
		{
			ID: paymentID, GroupID: flatID, Kind: domainexpense.KindPayment, Category: category.Payment,
			Currency: "USD", Date: time.Date(2026, 11, 6, 0, 0, 0, 0, time.UTC),
			Payers: []split.Payer{{PersonID: split.PersonID(beaID.String()), PaidMinor: 2000}},
			Shares: []split.Share{{PersonID: split.PersonID(meID.String()), OwedMinor: 2000}},
		},
	}
	require.Empty(t, cmp.Diff(expected, entries))
}

func TestListEntriesForPerson(t *testing.T) {
	t.Parallel()

	repo, _ := newTestRepository(t)
	entries, err := repo.ListEntriesForPerson(context.Background(), meID)
	require.NoError(t, err)

	var ids []uuid.UUID
	for _, entry := range entries {
		ids = append(ids, entry.ID)
	}
	require.Empty(t, cmp.Diff([]uuid.UUID{flatExpID, lisbonExpID, directExpID, paymentID}, ids))
}

func TestGetGroupAndGroupsForPerson(t *testing.T) {
	t.Parallel()

	repo, _ := newTestRepository(t)
	ctx := context.Background()

	group, err := repo.GetGroup(ctx, flatID)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domaingroup.Group{ID: flatID, Name: "Flat", DefaultCurrency: "USD", SimplifyDebts: true}, group))

	_, err = repo.GetGroup(ctx, uuid.MustParse("0195df03-b401-7000-8000-000000029999"))
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)

	groups, err := repo.ListGroupsForPerson(ctx, meID)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]domaingroup.Group{
		{ID: flatID, Name: "Flat", DefaultCurrency: "USD", SimplifyDebts: true},
		{ID: lisbonID, Name: "Lisbon", DefaultCurrency: "EUR", SimplifyDebts: false},
	}, groups))
}

func TestListGroupMembersAndFriends(t *testing.T) {
	t.Parallel()

	repo, _ := newTestRepository(t)
	ctx := context.Background()

	members, err := repo.ListGroupMembers(ctx, flatID)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Alex", "Bea"}, names(members)))

	friends, err := repo.ListFriends(ctx, meID)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Bea", "Cy", "Dee"}, names(friends)))
}

func TestGetPersonAndListPersons(t *testing.T) {
	t.Parallel()

	repo, _ := newTestRepository(t)
	ctx := context.Background()

	person, err := repo.GetPerson(ctx, beaID)
	require.NoError(t, err)
	expected := domainuser.User{
		ID: beaID, Email: "bea@example.com", HasIdentity: true,
		Name: "Bea", AvatarURL: "", DefaultCurrency: "USD", CreatedAt: createdAt, UpdatedAt: createdAt,
	}
	require.Empty(t, cmp.Diff(expected, person))

	_, err = repo.GetPerson(ctx, uuid.MustParse("0195df03-b401-7000-8000-000000019999"))
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)

	people, err := repo.ListPersons(ctx, []uuid.UUID{beaID, deeID})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]string{"Bea", "Dee"}, names(people)))

	empty, err := repo.ListPersons(ctx, nil)
	require.NoError(t, err)
	require.Empty(t, empty)
}

func TestListExpenseRecordsPrefersOwnActiveSchedule(t *testing.T) {
	t.Parallel()

	repo, pool := newTestRepository(t)
	ctx := context.Background()
	oldStoppedID := uuid.MustParse("0195df03-b401-7000-8000-000000040002")
	_, err := pool.Exec(ctx,
		"INSERT INTO recurring_schedules (id, template_expense_id, frequency, next_date, created_by_user_id, created_at, stopped_at) VALUES ($1, $2, 'monthly', $3, $4, $5, $5)",
		oldStoppedID, lisbonExpID, time.Date(2026, 11, 11, 0, 0, 0, 0, time.UTC), meID, createdAt)
	require.NoError(t, err)
	_, err = pool.Exec(ctx, "UPDATE expenses SET recurring_schedule_id = $1 WHERE id = $2", oldStoppedID, lisbonExpID)
	require.NoError(t, err)

	records, err := repo.ListExpenseRecords(ctx, meID, []uuid.UUID{lisbonExpID})
	require.NoError(t, err)
	require.Len(t, records, 1)
	require.Equal(t, domainexpense.RepeatWeekly, records[0].Repeat)
	require.Equal(t, scheduleID, records[0].RecurringScheduleID)

	_, err = pool.Exec(ctx, "UPDATE expenses SET recurring_schedule_id = $1 WHERE id = $2", scheduleID, flatExpID)
	require.NoError(t, err)
	records, err = repo.ListExpenseRecords(ctx, meID, []uuid.UUID{flatExpID})
	require.NoError(t, err)
	require.Len(t, records, 1)
	require.Equal(t, domainexpense.RepeatNone, records[0].Repeat)
	require.Equal(t, scheduleID, records[0].RecurringScheduleID)
}

func TestListExpenseRecords(t *testing.T) {
	t.Parallel()

	repo, _ := newTestRepository(t)
	records, err := repo.ListExpenseRecords(context.Background(), meID, []uuid.UUID{flatExpID, lisbonExpID})
	require.NoError(t, err)
	require.Len(t, records, 2)

	flat := records[0]
	require.Equal(t, flatExpID, flat.ID)
	require.Equal(t, domainexpense.KindExpense, flat.Kind)
	require.Equal(t, flatID, flat.GroupID)
	require.Equal(t, "Flat", flat.GroupName)
	require.Equal(t, "Fixture expense", flat.Description)
	require.Equal(t, category.Dining, flat.Category)
	require.Equal(t, money.Currency("USD"), flat.Currency)
	require.Equal(t, int64(10000), flat.TotalMinor)
	require.Equal(t, split.MethodItemized, flat.SplitMethod)
	require.Equal(t, domainexpense.RepeatNone, flat.Repeat)
	require.Equal(t, "receipts/abc.pdf", flat.ReceiptPath)
	require.True(t, flat.HasReceipt())
	require.Equal(t, 1, flat.CommentCount)
	require.Equal(t, "Alex", flat.CreatedBy.Name)
	require.Equal(t, "Alex", flat.UpdatedBy.Name)
	require.True(t, flat.CreatedAt.Equal(createdAt))
	require.True(t, flat.UpdatedAt.Equal(updatedAt))
	require.True(t, flat.DeletedAt.IsZero())
	require.Len(t, flat.Payers, 1)
	require.Equal(t, meID, flat.Payers[0].Person.ID)
	require.Equal(t, int64(10000), flat.Payers[0].PaidMinor)
	require.Len(t, flat.Shares, 2)
	require.Equal(t, meID, flat.Shares[0].Person.ID)
	require.Equal(t, int64(5000), flat.Shares[0].OwedMinor)
	require.Equal(t, "33.3333", flat.Shares[0].Value)
	require.Equal(t, beaID, flat.Shares[1].Person.ID)
	require.Equal(t, "66.6667", flat.Shares[1].Value)
	require.Empty(t, cmp.Diff([]string{"Pasta", "Wine"}, itemNames(flat.Items)))
	require.Empty(t, cmp.Diff([]string{"Alex", "Bea"}, names(flat.Items[0].People)))
	require.Empty(t, cmp.Diff([]string{"Alex"}, names(flat.Items[1].People)))

	lisbon := records[1]
	require.Equal(t, domainexpense.RepeatWeekly, lisbon.Repeat)
	require.Equal(t, scheduleID, lisbon.RecurringScheduleID)
	require.False(t, lisbon.HasReceipt())

	missing, err := repo.ListExpenseRecords(context.Background(), meID, nil)
	require.NoError(t, err)
	require.Empty(t, missing)
}

func itemNames(items []domainexpense.Item) []string {
	names := make([]string, 0, len(items))
	for _, item := range items {
		names = append(names, item.Name)
	}
	return names
}

func names(users []domainuser.User) []string {
	result := make([]string, 0, len(users))
	for _, user := range users {
		result = append(result, user.Name)
	}
	return result
}
