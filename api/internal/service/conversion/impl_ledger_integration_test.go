//go:build integration
// +build integration

package conversion_test

import (
	"context"
	"errors"
	"sync"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	"github.com/stretchr/testify/require"
)

var (
	placeholderID   = uuid.MustParse("0195df03-b401-7000-8000-0000000c0014")
	cyID            = uuid.MustParse("0195df03-b401-7000-8000-0000000c0011")
	pairwiseGroupID = uuid.MustParse("0195df03-b401-7000-8000-0000000c0012")
	filterGroupID   = uuid.MustParse("0195df03-b401-7000-8000-0000000c0013")
)

// TestCreateZeroesEverySourcePairwiseDebt covers an unsimplified group whose
// pairwise debts do not follow the member nets: alex owes bea USD 10 and bea
// owes cy USD 10 leaves bea at zero, so zeroing the nets alone would leave all
// three USD pairs standing.
func TestCreateZeroesEverySourcePairwiseDebt(t *testing.T) {
	for _, simplify := range []struct {
		name   string
		enable bool
	}{
		{name: "unsimplified", enable: false},
		{name: "simplified", enable: true},
	} {
		t.Run(simplify.name, func(t *testing.T) {
			t.Parallel()

			fixture := newFixture(t)
			insertUser(t, fixture.pool, domainuser.User{ID: cyID, Email: "cy@example.com", Name: "Cy"})
			insertGroup(t, fixture.pool, pairwiseGroupID, simplify.enable, alexID, beaID, cyID)
			insertExpense(t, fixture.pool, pairwiseGroupID, "USD", 1000,
				map[uuid.UUID]int64{beaID: 1000}, map[uuid.UUID]int64{alexID: 1000})
			insertExpense(t, fixture.pool, pairwiseGroupID, "USD", 1000,
				map[uuid.UUID]int64{cyID: 1000}, map[uuid.UUID]int64{beaID: 1000})

			_, err := fixture.service.Create(context.Background(), conversionservice.Input{
				Actor: fixture.alex, GroupID: pairwiseGroupID, Currency: "CAD",
			})
			require.NoError(t, err)

			debts := groupDebts(t, fixture, pairwiseGroupID, simplify.enable)
			require.Empty(t, debtsOf(debts, "USD"), "every source currency pair debt is zero")
			require.Equal(t, []ledger.Debt{{
				From:        ledger.PersonID(alexID.String()),
				To:          ledger.PersonID(cyID.String()),
				Currency:    "CAD",
				AmountMinor: 1500,
			}}, debtsOf(debts, "CAD"), "the target currency pairs carry the converted values")
		})
	}
}

// TestCreateZeroesTheDirectPairwiseDebt checks a direct friend conversion leaves
// nothing behind in the source currency between the two people.
func TestCreateZeroesTheDirectPairwiseDebt(t *testing.T) {
	t.Parallel()

	fixture := newFixture(t)
	insertFriendship(t, fixture.pool, alexID, beaID)
	insertExpense(t, fixture.pool, uuid.Nil, "USD", 1000,
		map[uuid.UUID]int64{beaID: 1000}, map[uuid.UUID]int64{alexID: 1000})

	_, err := fixture.service.Create(context.Background(), conversionservice.Input{
		Actor: fixture.alex, PersonID: beaID, Currency: "CAD",
	})
	require.NoError(t, err)

	entries, err := fixture.entries.ListEntriesForPerson(context.Background(), alexID)
	require.NoError(t, err)
	require.Equal(t, map[money.Currency]int64{"CAD": -1500}, directBalances(t, alexID, beaID, entries))
}

// TestCreateLeavesTheOtherFriendInTheirCurrency covers two direct balances:
// converting the one with bea moves only the edges the friend balance between
// alex and bea shows, so cy keeps theirs in euros.
func TestCreateLeavesTheOtherFriendInTheirCurrency(t *testing.T) {
	t.Parallel()

	fixture := newFixture(t)
	insertUser(t, fixture.pool, domainuser.User{ID: cyID, Email: "cy@example.com", Name: "Cy"})
	insertFriendship(t, fixture.pool, alexID, beaID)
	insertFriendship(t, fixture.pool, alexID, cyID)
	insertExpense(t, fixture.pool, uuid.Nil, "EUR", 400,
		map[uuid.UUID]int64{alexID: 400}, map[uuid.UUID]int64{alexID: 200, beaID: 200})
	insertExpense(t, fixture.pool, uuid.Nil, "EUR", 300,
		map[uuid.UUID]int64{alexID: 300}, map[uuid.UUID]int64{alexID: 100, beaID: 100, cyID: 100})
	ctx := context.Background()

	preview, err := fixture.service.Preview(ctx, conversionservice.Input{
		Actor: fixture.alex, PersonID: beaID, Currency: "USD",
	})
	require.NoError(t, err)
	created, err := fixture.service.Create(ctx, conversionservice.Input{
		Actor: fixture.alex, PersonID: beaID, Currency: "USD",
	})
	require.NoError(t, err)
	require.Equal(t, preview.Legs, created.Legs, "the write plans what the preview showed")

	entries, err := fixture.entries.ListEntriesForPerson(ctx, alexID)
	require.NoError(t, err)
	require.Equal(t, map[money.Currency]int64{"USD": 450}, directBalances(t, alexID, beaID, entries))
	require.Equal(t, map[money.Currency]int64{"EUR": 100}, directBalances(t, alexID, cyID, entries))
}

// TestConcurrentConversionsOfOneScopeDoNotDoubleCount runs two conversions of
// one group at the same time: the second one must find the balances already
// moved instead of zeroing them twice.
func TestConcurrentConversionsOfOneScopeDoNotDoubleCount(t *testing.T) {
	t.Parallel()

	fixture := newFixture(t)
	ctx := context.Background()
	inputs := []conversionservice.Input{
		{Actor: fixture.alex, GroupID: groupID, Currency: "CAD"},
		{Actor: fixture.alex, GroupID: groupID, Currency: "CAD"},
	}
	errs := make([]error, len(inputs))
	var wait sync.WaitGroup
	for index := range inputs {
		wait.Add(1)
		go func(index int) {
			defer wait.Done()
			_, errs[index] = fixture.service.Create(ctx, inputs[index])
		}(index)
	}
	wait.Wait()

	succeeded := 0
	for _, err := range errs {
		switch {
		case err == nil:
			succeeded++
		case errors.Is(err, domainconversion.ErrNothingToConvert):
		default:
			require.NoError(t, err)
		}
	}
	require.Equal(t, 1, succeeded, "only one conversion of a scope can find balances to move")
	require.Equal(t, map[money.Currency]map[uuid.UUID]int64{
		"CAD": {alexID: 1150, beaID: -1150},
		"EUR": {alexID: 0, beaID: 0},
		"USD": {alexID: 0, beaID: 0},
	}, nets(t, fixture), "the target holds exactly one conversion")
}

// TestConcurrentDirectConversionsDoNotDoubleCount runs two conversions of one
// friendship at the same time: the pair locks the same scope whichever of the
// two acts, so only one of them can move the balances.
func TestConcurrentDirectConversionsDoNotDoubleCount(t *testing.T) {
	t.Parallel()

	fixture := newFixture(t)
	insertFriendship(t, fixture.pool, alexID, beaID)
	insertExpense(t, fixture.pool, uuid.Nil, "USD", 1000,
		map[uuid.UUID]int64{beaID: 1000}, map[uuid.UUID]int64{alexID: 1000})
	ctx := context.Background()
	inputs := []conversionservice.Input{
		{Actor: fixture.alex, PersonID: beaID, Currency: "CAD"},
		{Actor: fixture.alex, PersonID: beaID, Currency: "CAD"},
	}
	errs := make([]error, len(inputs))
	var wait sync.WaitGroup
	for index := range inputs {
		wait.Add(1)
		go func(index int) {
			defer wait.Done()
			_, errs[index] = fixture.service.Create(ctx, inputs[index])
		}(index)
	}
	wait.Wait()

	succeeded := 0
	for _, err := range errs {
		switch {
		case err == nil:
			succeeded++
		case errors.Is(err, domainconversion.ErrNothingToConvert):
		default:
			require.NoError(t, err)
		}
	}
	require.Equal(t, 1, succeeded, "only one conversion of a friendship can find balances to move")

	entries, err := fixture.entries.ListEntriesForPerson(ctx, alexID)
	require.NoError(t, err)
	require.Equal(t, map[money.Currency]int64{"CAD": -1500}, directBalances(t, alexID, beaID, entries))
}

// TestClaimPlaceholderKeepsADirectConversion covers claiming the name-only
// placeholder of a direct conversion: the conversion, its legs and the ledger
// effect move to the claimer as they were.
func TestClaimPlaceholderKeepsADirectConversion(t *testing.T) {
	t.Parallel()

	fixture := newFixture(t)
	ctx := context.Background()
	insertUser(t, fixture.pool, domainuser.User{ID: cyID, Email: "cy@example.com", Name: "Cy"})
	insertPlaceholder(t, fixture.pool, placeholderID, "Grandma")
	insertGroupMember(t, fixture.pool, groupID, placeholderID)
	insertFriendship(t, fixture.pool, alexID, placeholderID)
	insertExpense(t, fixture.pool, uuid.Nil, "USD", 1000,
		map[uuid.UUID]int64{alexID: 1000}, map[uuid.UUID]int64{placeholderID: 1000})

	created, err := fixture.service.Create(ctx, conversionservice.Input{
		Actor: fixture.alex, PersonID: placeholderID, Currency: "CAD",
	})
	require.NoError(t, err)
	require.Equal(t, int64(-1500), legOf(created, placeholderID).To.AmountMinor)

	groups := grouprepo.NewGroupRepository(fixture.queries, repositorydb.NewPgxTransactor(fixture.pool), fixture.activities)
	_, err = groups.ClaimPlaceholder(ctx, domaingroup.Claim{
		GroupID: groupID, ClaimerID: cyID, PlaceholderID: placeholderID, ActorUserID: cyID, ClaimedAt: createdAt,
	})
	require.NoError(t, err)

	stored, err := fixture.service.Get(ctx, conversionservice.GetInput{Actor: fixture.alex, ConversionID: created.ID})
	require.NoError(t, err)
	require.Len(t, stored.Legs, 2)
	require.Equal(t, int64(-1500), legOf(stored, cyID).To.AmountMinor)
	require.Equal(t, int64(1500), legOf(stored, alexID).To.AmountMinor)

	var legCount int
	require.NoError(t, fixture.pool.QueryRow(ctx,
		"SELECT count(*) FROM expenses WHERE conversion_id = $1 AND deleted_at IS NULL", created.ID).Scan(&legCount))
	require.Equal(t, 2, legCount, "the conversion keeps its legs")

	entries, err := fixture.entries.ListEntriesForPerson(ctx, alexID)
	require.NoError(t, err)
	require.Equal(t, map[money.Currency]int64{"CAD": 1500}, directBalances(t, alexID, cyID, entries))
}

// TestListExpensesFindsAConversionFromAnyLeg covers a person filter on a
// conversion: alex holds USD +10 and EUR -10 at a 1:1 rate, so their converted
// value is zero and they appear in the source legs but not the target leg.
func TestListExpensesFindsAConversionFromAnyLeg(t *testing.T) {
	t.Parallel()

	fixture := newFixture(t)
	insertUser(t, fixture.pool, domainuser.User{ID: cyID, Email: "cy@example.com", Name: "Cy"})
	insertGroup(t, fixture.pool, filterGroupID, false, alexID, beaID, cyID)
	insertExpense(t, fixture.pool, filterGroupID, "USD", 1000,
		map[uuid.UUID]int64{alexID: 1000}, map[uuid.UUID]int64{cyID: 1000})
	insertExpense(t, fixture.pool, filterGroupID, "EUR", 1500,
		map[uuid.UUID]int64{beaID: 1500}, map[uuid.UUID]int64{alexID: 1500})

	created, err := fixture.service.Create(context.Background(), conversionservice.Input{
		Actor: fixture.alex, GroupID: filterGroupID, Currency: "CAD",
	})
	require.NoError(t, err)
	require.Zero(t, legOf(created, alexID).To.AmountMinor, "alex's converted value cancels out")

	for _, personID := range []uuid.UUID{alexID, beaID, cyID} {
		page, err := fixture.expenses.ListExpenses(context.Background(), domainexpense.ListQuery{
			ActorUserID: alexID, GroupID: filterGroupID, PersonID: personID, Limit: 50,
		})
		require.NoError(t, err)
		require.Equal(t, 1, conversionCount(page.Expenses), "the conversion is listed for %s", personID)
		require.Equal(t, created.ID, conversionOf(page.Expenses).ConversionID)
	}
}

func insertUser(t *testing.T, pool *pgxpool.Pool, person domainuser.User) {
	t.Helper()

	_, err := pool.Exec(context.Background(),
		"INSERT INTO users (id, email, name, avatar_url, default_currency, created_at, updated_at) VALUES ($1, $2, $3, '', 'USD', $4, $4)",
		person.ID, person.Email, person.Name, createdAt)
	require.NoError(t, err)
	_, err = pool.Exec(context.Background(),
		"INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, created_at, updated_at) VALUES (gen_random_uuid(), $1, 'google', $2, $3, true, $4, $4)",
		person.ID, "google:"+person.Email, person.Email, createdAt)
	require.NoError(t, err)
}

func insertPlaceholder(t *testing.T, pool *pgxpool.Pool, id uuid.UUID, name string) {
	t.Helper()

	_, err := pool.Exec(context.Background(),
		"INSERT INTO users (id, name, created_at, updated_at) VALUES ($1, $2, $3, $3)", id, name, createdAt)
	require.NoError(t, err)
}

func insertGroupMember(t *testing.T, pool *pgxpool.Pool, group, person uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(context.Background(),
		"INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3)", group, person, createdAt)
	require.NoError(t, err)
}

func insertFriendship(t *testing.T, pool *pgxpool.Pool, first, second uuid.UUID) {
	t.Helper()

	low, high := first, second
	if high.String() < low.String() {
		low, high = high, low
	}
	_, err := pool.Exec(context.Background(),
		"INSERT INTO friendships (user_low_id, user_high_id, created_at) VALUES ($1, $2, $3)", low, high, createdAt)
	require.NoError(t, err)
}

func insertGroup(t *testing.T, pool *pgxpool.Pool, group uuid.UUID, simplify bool, members ...uuid.UUID) {
	t.Helper()

	_, err := pool.Exec(context.Background(),
		"INSERT INTO groups (id, name, kind, default_currency, simplify_debts, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1, 'Flat', 'home', 'USD', $2, $3, $4, $5, $5)",
		group, simplify, "invite-"+group.String(), members[0], createdAt)
	require.NoError(t, err)
	for _, member := range members {
		_, err = pool.Exec(context.Background(),
			"INSERT INTO group_members (group_id, user_id, joined_at) VALUES ($1, $2, $3)", group, member, createdAt)
		require.NoError(t, err)
	}
}

func insertExpense(t *testing.T, pool *pgxpool.Pool, group uuid.UUID, currency money.Currency, total int64, payers, shares map[uuid.UUID]int64) {
	t.Helper()

	id := uuid.Must(uuid.NewV7())
	_, err := pool.Exec(context.Background(),
		"INSERT INTO expenses (id, group_id, kind, description, category, currency, total_minor, split_method, extras_minor, expense_date, notes, created_by_user_id, updated_by_user_id, created_at, updated_at) VALUES ($1, $2, 'expense', 'Fixture expense', 'general', $3, $4, 'equal', 0, $5, '', $6, $6, $7, $7)",
		id, nullableUUID(group), currency.String(), total, createdAt, alexID, createdAt)
	require.NoError(t, err)
	for person, paid := range payers {
		_, err = pool.Exec(context.Background(), "INSERT INTO expense_payers (expense_id, user_id, paid_minor) VALUES ($1, $2, $3)", id, person, paid)
		require.NoError(t, err)
	}
	for person, owed := range shares {
		_, err = pool.Exec(context.Background(), "INSERT INTO expense_shares (expense_id, user_id, owed_minor) VALUES ($1, $2, $3)", id, person, owed)
		require.NoError(t, err)
	}
}

func nullableUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

func groupDebts(t *testing.T, fixture fixture, group uuid.UUID, simplify bool) []ledger.Debt {
	t.Helper()

	entries, err := fixture.entries.ListEntriesByGroup(context.Background(), group)
	require.NoError(t, err)

	return ledger.GroupDebts(entryList(entries), simplify)
}

func debtsOf(debts []ledger.Debt, currency money.Currency) []ledger.Debt {
	matching := make([]ledger.Debt, 0, len(debts))
	for _, debt := range debts {
		if debt.Currency == currency {
			matching = append(matching, debt)
		}
	}

	return matching
}

func directBalances(t *testing.T, me, other uuid.UUID, entries []domainbalance.Entry) map[money.Currency]int64 {
	t.Helper()

	balances := make(map[money.Currency]int64)
	for _, balance := range ledger.FriendBalances(ledger.PersonID(me.String()), entryList(entries), nil) {
		if balance.PersonID != ledger.PersonID(other.String()) || balance.DirectMinor == 0 {
			continue
		}
		balances[balance.Currency] = balance.DirectMinor
	}

	return balances
}

func legOf(created conversionservice.Conversion, personID uuid.UUID) conversionservice.Leg {
	for _, leg := range created.Legs {
		if leg.Person.ID == personID {
			return leg
		}
	}

	return conversionservice.Leg{}
}

func conversionCount(expenses []domainexpense.Expense) int {
	count := 0
	for _, expense := range expenses {
		if expense.IsConversion() {
			count++
		}
	}

	return count
}

func conversionOf(expenses []domainexpense.Expense) domainexpense.Expense {
	for _, expense := range expenses {
		if expense.IsConversion() {
			return expense
		}
	}

	return domainexpense.Expense{}
}
