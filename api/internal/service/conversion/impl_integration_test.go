//go:build integration
// +build integration

package conversion_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	conversionrepo "github.com/pl3lee/chipin/api/internal/repository/conversion"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

var (
	alexID       = uuid.MustParse("0195df03-b401-7000-8000-0000000c0001")
	beaID        = uuid.MustParse("0195df03-b401-7000-8000-0000000c0002")
	groupID      = uuid.MustParse("0195df03-b401-7000-8000-0000000c0003")
	usdExpenseID = uuid.MustParse("0195df03-b401-7000-8000-0000000c0004")
	eurExpenseID = uuid.MustParse("0195df03-b401-7000-8000-0000000c0005")
	createdAt    = time.Date(2026, 11, 20, 9, 0, 0, 0, time.UTC)
)

type fixedGateway struct{}

func (fixedGateway) GetRates(_ context.Context, base money.Currency) (domainfx.Rates, error) {
	switch base {
	case "USD":
		return domainfx.Rates{Base: "USD", Date: "2026-11-19", Quotes: map[money.Currency]string{"CAD": "1.5"}}, nil
	case "EUR":
		return domainfx.Rates{Base: "EUR", Date: "2026-11-18", Quotes: map[money.Currency]string{"CAD": "1", "USD": "1.5"}}, nil
	default:
		return domainfx.Rates{}, domainfx.ErrRateNotFound
	}
}

type fixture struct {
	service    *conversionservice.ConversionServiceImpl
	entries    *ledgerentriesrepo.LedgerEntryRepositoryImpl
	expenses   *expenserepo.ExpenseRepositoryImpl
	activities *activityrepo.ActivityRepositoryImpl
	queries    *sqlc.Queries
	pool       *pgxpool.Pool
	alex       domainuser.User
}

func newFixture(t *testing.T) fixture {
	t.Helper()

	pool := testpostgres.NewPool(t)
	ctx := context.Background()
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activities := activityrepo.NewActivityRepository(queries, transactor)
	entries := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	conversions := conversionrepo.NewConversionRepository(queries, transactor, activities, entries)
	expenses := expenserepo.NewExpenseRepository(queries, transactor, activities, peoplerepo.NewPeopleRepository(queries, transactor), grouprepo.NewGroupRepository(queries, transactor, activities))
	service := conversionservice.NewConversionService(entries, conversions, fixedGateway{})

	seed(t, pool, ctx)

	return fixture{
		service:    service,
		entries:    entries,
		expenses:   expenses,
		activities: activities,
		queries:    queries,
		pool:       pool,
		alex:       domainuser.User{ID: alexID, Name: "Alex", DefaultCurrency: "USD"},
	}
}

func seed(t *testing.T, pool *pgxpool.Pool, ctx context.Context) {
	t.Helper()

	for _, person := range []struct {
		id    uuid.UUID
		email string
		name  string
	}{{alexID, "alex@example.com", "Alex"}, {beaID, "bea@example.com", "Bea"}} {
		_, err := pool.Exec(ctx,
			"INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1, $2, $3, '', 'USD', $4, $4)",
			person.id, person.email, person.name, createdAt)
		require.NoError(t, err)
		_, err = pool.Exec(ctx,
			"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, $4, $4)",
			person.id, "google:"+person.email, person.email, createdAt)
		require.NoError(t, err)
	}
	_, err := pool.Exec(ctx,
		"INSERT INTO groups (id, name, kind, default_currency, simplify_debts, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1, 'Flat', 'home', 'USD', true, 'flat-token', $2, $3, $3)",
		groupID, alexID, createdAt)
	require.NoError(t, err)
	for _, member := range []uuid.UUID{alexID, beaID} {
		_, err := pool.Exec(ctx, "INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3)", groupID, member, createdAt)
		require.NoError(t, err)
	}

	expenses := []struct {
		id       uuid.UUID
		currency string
		total    int64
	}{
		{usdExpenseID, "USD", 1000},
		{eurExpenseID, "EUR", 800},
	}
	for _, expense := range expenses {
		_, err := pool.Exec(ctx,
			"INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, extras_minor, expense_date, notes, created_by_user_id, updated_by_user_id, created_at, updated_at) VALUES ($1, $2, 'expense', 'Fixture expense', 'general', $3, $4, 'equal', 0, $5, '', $6, $6, $7, $7)",
			expense.id, groupID, expense.currency, expense.total, createdAt, alexID, createdAt)
		require.NoError(t, err)
		_, err = pool.Exec(ctx, "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, $3)", expense.id, alexID, expense.total)
		require.NoError(t, err)
		for _, share := range []struct {
			person uuid.UUID
			owed   int64
		}{{alexID, expense.total / 2}, {beaID, expense.total / 2}} {
			_, err = pool.Exec(ctx, "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, $3)", expense.id, share.person, share.owed)
			require.NoError(t, err)
		}
	}
}

func nets(t *testing.T, fixture fixture) map[money.Currency]map[uuid.UUID]int64 {
	t.Helper()

	entries, err := fixture.entries.ListEntriesByGroup(context.Background(), groupID)
	require.NoError(t, err)
	converted := make(map[money.Currency]map[uuid.UUID]int64)
	for currency, byPerson := range ledger.Nets(entryList(entries)) {
		people := make(map[uuid.UUID]int64, len(byPerson))
		for person, amount := range byPerson {
			personID, parseErr := uuid.Parse(string(person))
			require.NoError(t, parseErr)
			people[personID] = amount
		}
		converted[currency] = people
	}

	return converted
}

func entryList(entries []domainbalance.Entry) []ledger.Entry {
	converted := make([]ledger.Entry, 0, len(entries))
	for _, entry := range entries {
		converted = append(converted, entry.LedgerEntry())
	}

	return converted
}

func TestCreateDeleteAndRestoreMoveTheLedger(t *testing.T) {
	fixture := newFixture(t)
	ctx := context.Background()

	require.Equal(t, map[money.Currency]map[uuid.UUID]int64{
		"EUR": {alexID: 400, beaID: -400},
		"USD": {alexID: 500, beaID: -500},
	}, nets(t, fixture))

	created, err := fixture.service.Create(ctx, conversionservice.Input{Actor: fixture.alex, GroupID: groupID, Currency: "CAD"})
	require.NoError(t, err)
	require.Equal(t, domainconversion.ScopeGroup, created.Scope)
	require.Equal(t, "2026-11-19", created.RatesDate)
	require.Len(t, created.Legs, 2)
	require.Equal(t, int64(1150), created.Legs[0].To.AmountMinor)
	require.Equal(t, int64(-1150), created.Legs[1].To.AmountMinor)

	require.Equal(t, map[money.Currency]map[uuid.UUID]int64{
		"CAD": {alexID: 1150, beaID: -1150},
		"EUR": {alexID: 0, beaID: 0},
		"USD": {alexID: 0, beaID: 0},
	}, nets(t, fixture))

	require.Equal(t, int64(1), unreadCount(t, fixture, beaID))
	require.Equal(t, int64(0), unreadCount(t, fixture, alexID))

	found, err := fixture.service.Get(ctx, conversionservice.GetInput{Actor: fixture.alex, ConversionID: created.ID})
	require.NoError(t, err)
	require.Equal(t, created.Legs, found.Legs)

	listed, err := fixture.expenses.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: alexID, GroupID: groupID, Limit: 50})
	require.NoError(t, err)
	require.Len(t, listed.Expenses, 3)
	conversions := 0
	primaryID := uuid.Nil
	for _, expense := range listed.Expenses {
		if expense.IsConversion() {
			conversions++
			primaryID = expense.ID
			require.Equal(t, created.ID, expense.ConversionID)
			require.Equal(t, domainexpense.KindConversion, expense.Kind)
		}
	}
	require.Equal(t, 1, conversions)
	requireActivity(t, feed(t, fixture, beaID), domainactivity.KindCurrencyConverted, primaryID)

	expanded, err := fixture.expenses.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: alexID, GroupID: groupID, IncludeConversionLegs: true, Limit: 50})
	require.NoError(t, err)
	require.Len(t, expanded.Expenses, 5)

	deleted, err := fixture.service.Delete(ctx, conversionservice.DeleteInput{Actor: fixture.alex, ConversionID: created.ID})
	require.NoError(t, err)
	require.False(t, deleted.DeletedAt.IsZero())
	require.Equal(t, map[money.Currency]map[uuid.UUID]int64{
		"EUR": {alexID: 400, beaID: -400},
		"USD": {alexID: 500, beaID: -500},
	}, nets(t, fixture))
	require.Equal(t, int64(2), unreadCount(t, fixture, beaID))
	require.Equal(t, int64(0), unreadCount(t, fixture, alexID))
	requireActivity(t, feed(t, fixture, beaID), domainactivity.KindConversionDeleted, primaryID)

	restored, err := fixture.service.Restore(ctx, conversionservice.DeleteInput{Actor: fixture.alex, ConversionID: created.ID})
	require.NoError(t, err)
	require.True(t, restored.DeletedAt.IsZero())
	require.Equal(t, map[money.Currency]map[uuid.UUID]int64{
		"CAD": {alexID: 1150, beaID: -1150},
		"EUR": {alexID: 0, beaID: 0},
		"USD": {alexID: 0, beaID: 0},
	}, nets(t, fixture))
	require.Equal(t, int64(3), unreadCount(t, fixture, beaID))
	require.Equal(t, int64(0), unreadCount(t, fixture, alexID))
	requireActivity(t, feed(t, fixture, beaID), domainactivity.KindConversionRestored, primaryID)

	_, err = fixture.service.Restore(ctx, conversionservice.DeleteInput{Actor: fixture.alex, ConversionID: created.ID})
	require.NoError(t, err)
	require.Len(t, feed(t, fixture, beaID), 3)
}

func unreadCount(t *testing.T, fixture fixture, personID uuid.UUID) int64 {
	t.Helper()

	count, err := fixture.queries.CountUnreadActivities(context.Background(), pgUUID(personID))
	require.NoError(t, err)

	return count
}

func feed(t *testing.T, fixture fixture, personID uuid.UUID) []domainactivity.FeedItem {
	t.Helper()

	page, err := fixture.activities.ListFeed(context.Background(), domainactivity.FeedQuery{UserID: personID, Limit: 10})
	require.NoError(t, err)

	return page.Items
}

// requireActivity checks the newest feed item is one conversion activity, so the
// feed keeps the undo and the restore next to the conversion itself.
func requireActivity(t *testing.T, items []domainactivity.FeedItem, kind domainactivity.Kind, primaryID uuid.UUID) {
	t.Helper()

	require.NotEmpty(t, items)
	require.Equal(t, kind, items[0].Kind)
	require.Equal(t, primaryID, items[0].ExpenseID)
	require.Equal(t, "CAD", items[0].Payload.Currency)
	require.Equal(t, "Converted to CAD", items[0].Payload.ExpenseDescription)
}

func pgUUID(value uuid.UUID) pgtype.UUID {
	return pgtype.UUID{Bytes: value, Valid: true}
}
