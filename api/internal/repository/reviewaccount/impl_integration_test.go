//go:build integration

package reviewaccount_test

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	conversionrepo "github.com/pl3lee/chipin/api/internal/repository/conversion"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	identityrepo "github.com/pl3lee/chipin/api/internal/repository/identity"
	ledgerentriesrepo "github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	recurringrepo "github.com/pl3lee/chipin/api/internal/repository/recurring"
	reviewaccountrepo "github.com/pl3lee/chipin/api/internal/repository/reviewaccount"
	"github.com/pl3lee/chipin/api/internal/seed"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

const (
	reviewEmail = "app-review@example.com"
	secondEmail = "second@example.com"
)

type harness struct {
	pool        *pgxpool.Pool
	repo        *reviewaccountrepo.RepositoryImpl
	groups      *groupservice.GroupServiceImpl
	expenses    *expenseservice.ExpenseServiceImpl
	conversions *conversionservice.ConversionServiceImpl
	signIn      *identityrepo.SignInRepositoryImpl
}

// fixedRates answers every table with the one quote a JPY group needs, so a
// conversion can be recorded without a rate source.
type fixedRates struct{}

func (fixedRates) GetRates(_ context.Context, base money.Currency) (domainfx.Rates, error) {
	quotes := map[money.Currency]string{"USD": "0.00625"}
	if base == "USD" {
		quotes = map[money.Currency]string{"JPY": "160"}
	}

	return domainfx.NewRates(base, "2026-01-15", quotes)
}

func newHarness(t *testing.T) *harness {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activities := activityrepo.NewActivityRepository(queries, transactor)
	people := peoplerepo.NewPeopleRepository(queries, transactor)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activities)
	ledgerEntries := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activities)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activities, ledgerEntries)

	return &harness{
		pool:   pool,
		repo:   reviewaccountrepo.NewReviewAccountRepository(pool),
		signIn: identityrepo.NewSignInRepository(queries, transactor),
		groups: groupservice.NewGroupService(groupRepository, people, balanceservice.NewBalanceService(ledgerEntries, nil)),
		expenses: expenseservice.NewExpenseService(
			expenseRepository, recurringRepository, nil, nil,
		),
		conversions: conversionservice.NewConversionService(ledgerEntries, conversionRepository, fixedRates{}),
	}
}

func (h *harness) deps() seed.Deps {
	return seed.Deps{Groups: h.groups, Expenses: h.expenses, Conversions: h.conversions}
}

func (h *harness) ensurePerson(t *testing.T) domainuser.User {
	t.Helper()

	person, err := h.repo.EnsurePerson(context.Background(), reviewaccountrepo.EnsureInput{
		Email:           reviewEmail,
		Name:            seed.ReviewPersonName,
		DefaultCurrency: domainuser.DefaultCurrency,
		Now:             time.Now().UTC(),
	})
	require.NoError(t, err)

	return person
}

func (h *harness) seedReview(t *testing.T) (domainuser.User, seed.Report) {
	t.Helper()

	person := h.ensurePerson(t)
	report, err := seed.RunReview(context.Background(), h.deps(), person)
	require.NoError(t, err)

	return person, report
}

// signInPerson makes a real person with a Google identity, the way a Google
// sign-in would, without a browser.
func (h *harness) signInPerson(t *testing.T, email string, name string) domainuser.User {
	t.Helper()

	now := time.Now().UTC()
	resolved, err := h.signIn.ResolveSignIn(context.Background(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:                 newID(t),
			Provider:           domainidentity.ProviderGoogle,
			Subject:            "google-" + email,
			Email:              email,
			EmailVerified:      true,
			EmailAuthoritative: true,
			CreatedAt:          now,
			UpdatedAt:          now,
		},
		NewUser: domainuser.User{
			ID:              newID(t),
			Name:            name,
			DefaultCurrency: domainuser.DefaultCurrency,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	require.NoError(t, err)

	return resolved.User
}

func newID(t *testing.T) uuid.UUID {
	t.Helper()

	id, err := uuid.NewV7()
	require.NoError(t, err)

	return id
}

func (h *harness) count(t *testing.T, query string, args ...any) int {
	t.Helper()

	var value int
	require.NoError(t, h.pool.QueryRow(context.Background(), query, args...).Scan(&value))

	return value
}

func TestReviewAccountSeedMakesThePersonAndEveryScreensData(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person := h.ensurePerson(t)

	require.Equal(t, reviewEmail, person.Email)
	require.Equal(t, seed.ReviewPersonName, person.Name)
	require.True(t, person.HasIdentity)

	again := h.ensurePerson(t)
	require.Empty(t, cmp.Diff(person, again))

	report, err := seed.RunReview(context.Background(), h.deps(), person)
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(seed.Report{Groups: 3, Expenses: 20, Payments: 1, Comments: 4, Conversions: 1}, report))

	require.Equal(t, 3, h.count(t, `SELECT count(*) FROM groups`))
	require.Equal(t, 1, h.count(t, `SELECT count(*) FROM currency_conversions`))
	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM users WHERE created_by_user_id = $1 AND email IS NOT NULL`, person.ID))
	// Every counterparty is a placeholder the review person made.
	require.GreaterOrEqual(t, h.count(t, `SELECT count(*) FROM users WHERE created_by_user_id = $1`, person.ID), 4)
	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM users u WHERE u.created_by_user_id = $1 AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)`, person.ID))
	// Friends, a direct expense, a payment and a conversation all exist.
	require.GreaterOrEqual(t, h.count(t, `SELECT count(*) FROM friendships WHERE user_low_id = $1 OR user_high_id = $1`, person.ID), 4)
	require.Equal(t, 2, h.count(t, `SELECT count(*) FROM expenses WHERE group_id IS NULL AND created_by_user_id = $1 AND deleted_at IS NULL`, person.ID))
	require.Equal(t, 1, h.count(t, `SELECT count(*) FROM expenses WHERE kind = 'payment' AND created_by_user_id = $1`, person.ID))
	require.GreaterOrEqual(t, h.count(t, `SELECT count(*) FROM expense_comments`), 3)
	require.GreaterOrEqual(t, h.count(t, `SELECT count(*) FROM activities`), 20)

	_, err = seed.RunReview(context.Background(), h.deps(), person)
	require.ErrorIs(t, err, seed.ErrAlreadySeeded)
}

func TestReviewAccountResetDeletesOnlyTheReviewPersonsOwnData(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)

	// An unrelated person with a group and an expense of their own.
	other := h.signInPerson(t, secondEmail, "Second Person")
	otherGroup, err := h.groups.CreateGroup(context.Background(), groupservice.CreateGroupInput{
		User: other, Name: "Other household", Kind: "home", DefaultCurrency: "USD",
	})
	require.NoError(t, err)
	_, err = h.expenses.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{
		Actor: other,
		Expense: domainexpense.Input{
			Kind: domainexpense.KindExpense, GroupID: otherGroup.Group.ID, Description: "Other rent",
			Category: "rent", Currency: "USD", TotalMinor: 1000, Date: time.Now().UTC(),
			Payers: []domainexpense.Payer{{Person: other, PaidMinor: 1000}},
			Split: domainexpense.SplitInput{Method: "equal", Participants: []domainexpense.Participant{
				{PersonID: other.ID},
			}},
		},
	})
	require.NoError(t, err)
	unrelated := snapshot(t, h.pool, other.ID)

	dryRun, err := h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{})
	require.NoError(t, err)
	require.Len(t, dryRun.Groups, 3)
	require.Len(t, dryRun.DirectExpenses, 2)
	require.GreaterOrEqual(t, len(dryRun.PlaceholderIDs), 4)
	require.Equal(t, 3, h.count(t, `SELECT count(*) FROM groups WHERE created_by_user_id = $1`, person.ID))

	plan, err := h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(dryRun, plan))

	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM groups WHERE created_by_user_id = $1`, person.ID))
	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM expenses WHERE group_id IS NULL AND created_by_user_id = $1`, person.ID))
	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM users WHERE created_by_user_id = $1`, person.ID))
	require.Equal(t, 1, h.count(t, `SELECT count(*) FROM sign_in_identities WHERE user_id = $1`, person.ID))

	require.Empty(t, cmp.Diff(unrelated, snapshot(t, h.pool, other.ID)))

	// The person stays, so the command seeds them again after a reset.
	require.Empty(t, cmp.Diff(person, h.ensurePerson(t)))
	report, err := seed.RunReview(context.Background(), h.deps(), person)
	require.NoError(t, err)
	require.Equal(t, 3, report.Groups)
}

func TestReviewAccountResetRefusesASharedGroup(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	other := h.signInPerson(t, secondEmail, "Second Person")

	groups, err := h.groups.ListGroups(context.Background(), groupservice.ListGroupsInput{UserID: person.ID})
	require.NoError(t, err)
	require.Len(t, groups.Groups, 3)
	shared := groups.Groups[0]
	_, err = h.groups.AddMember(context.Background(), groupservice.AddMemberInput{
		UserID: person.ID, GroupID: shared.ID, PersonID: other.ID,
	})
	require.NoError(t, err)

	before := snapshot(t, h.pool, person.ID)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})

	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, err, &refusal)
	require.Empty(t, cmp.Diff([]reviewaccountrepo.ResetGroup{{ID: shared.ID, Name: shared.Name}}, refusal.Groups))
	require.Contains(t, refusal.Error(), shared.ID.String())
	require.Empty(t, cmp.Diff(before, snapshot(t, h.pool, person.ID)))
}

func TestReviewAccountResetRefusesADirectExpenseWithARealPerson(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	other := h.signInPerson(t, secondEmail, "Second Person")

	created, err := h.expenses.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{
		Actor: person,
		Expense: domainexpense.Input{
			Kind: domainexpense.KindExpense, Description: "Concert with a real person",
			Category: "entertainment", Currency: "USD", TotalMinor: 4000, Date: time.Now().UTC(),
			Payers: []domainexpense.Payer{{Person: person, PaidMinor: 4000}},
			Split: domainexpense.SplitInput{Method: "equal", Participants: []domainexpense.Participant{
				{PersonID: person.ID},
				{PersonID: other.ID},
			}},
		},
	})
	require.NoError(t, err)

	before := snapshot(t, h.pool, person.ID)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})

	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, err, &refusal)
	require.Len(t, refusal.DirectExpenses, 1)
	require.Equal(t, created.ID, refusal.DirectExpenses[0].ID)
	require.Contains(t, refusal.Error(), created.ID.String())
	require.Empty(t, cmp.Diff(before, snapshot(t, h.pool, person.ID)))
}

func TestReviewAccountSeedRefusesAnAddressAnotherPersonOwns(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	h.signInPerson(t, reviewEmail, "Someone Else")

	_, err := h.repo.EnsurePerson(context.Background(), reviewaccountrepo.EnsureInput{
		Email:           reviewEmail,
		Name:            seed.ReviewPersonName,
		DefaultCurrency: domainuser.DefaultCurrency,
		Now:             time.Now().UTC(),
	})
	require.ErrorIs(t, err, reviewaccountrepo.ErrEmailOwnedByAnotherPerson)

	_, err = h.repo.FindPerson(context.Background())
	require.ErrorIs(t, err, reviewaccountrepo.ErrPersonNotFound)
}

type accountSnapshot struct {
	Users       []userRow
	Groups      []groupRow
	Members     []memberRow
	Expenses    []expenseRow
	Payers      []payerRow
	Shares      []shareRow
	Conversions []conversionRow
	Identities  []identityRow
	Friendships []friendshipRow
}

type userRow struct {
	ID              uuid.UUID
	Email           *string
	Name            string
	DefaultCurrency string
	DeletedAt       *time.Time
}

type groupRow struct {
	ID       uuid.UUID
	Name     string
	Currency string
}

type memberRow struct {
	GroupID   uuid.UUID
	UserID    uuid.UUID
	RemovedAt *time.Time
}

type expenseRow struct {
	ID          uuid.UUID
	GroupID     *uuid.UUID
	Kind        string
	Description string
	Currency    string
	TotalMinor  int64
	DeletedAt   *time.Time
}

type payerRow struct {
	ExpenseID uuid.UUID
	UserID    uuid.UUID
	PaidMinor int64
}

type shareRow struct {
	ExpenseID uuid.UUID
	UserID    uuid.UUID
	OwedMinor int64
}

type conversionRow struct {
	ID       uuid.UUID
	GroupID  *uuid.UUID
	Currency string
}

type identityRow struct {
	ID       uuid.UUID
	UserID   uuid.UUID
	Provider string
	Subject  string
}

type friendshipRow struct {
	Low  uuid.UUID
	High uuid.UUID
}

// snapshot reads the rows a reset could touch, for the person and the groups
// they are in, so a refusal can be compared row for row with what was there.
func snapshot(t *testing.T, pool *pgxpool.Pool, personID uuid.UUID) accountSnapshot {
	t.Helper()

	var snapshotValue accountSnapshot

	snapshotValue.Users = queryRows(t, pool, `SELECT id, email::text, name, default_currency, deleted_at FROM users WHERE id = $1 OR created_by_user_id = $1 ORDER BY id`, func(row pgx.Rows) userRow {
		var value userRow
		require.NoError(t, row.Scan(&value.ID, &value.Email, &value.Name, &value.DefaultCurrency, &value.DeletedAt))
		return value
	}, personID)

	snapshotValue.Groups = queryRows(t, pool, `SELECT g.id, g.name, g.default_currency FROM groups g WHERE g.created_by_user_id = $1 OR EXISTS (SELECT 1 FROM group_members gm WHERE gm.group_id = g.id AND gm.user_id = $1) ORDER BY g.id`, func(row pgx.Rows) groupRow {
		var value groupRow
		require.NoError(t, row.Scan(&value.ID, &value.Name, &value.Currency))
		return value
	}, personID)

	snapshotValue.Members = queryRows(t, pool, `SELECT gm.group_id, gm.user_id, gm.removed_at FROM group_members gm WHERE gm.user_id = $1 OR gm.group_id IN (SELECT group_id FROM group_members WHERE user_id = $1) ORDER BY gm.group_id, gm.user_id`, func(row pgx.Rows) memberRow {
		var value memberRow
		require.NoError(t, row.Scan(&value.GroupID, &value.UserID, &value.RemovedAt))
		return value
	}, personID)

	snapshotValue.Expenses = queryRows(t, pool, `SELECT e.id, e.group_id, e.kind, e.description, e.currency, e.total_minor, e.deleted_at FROM expenses e WHERE e.created_by_user_id = $1 OR e.group_id IN (SELECT group_id FROM group_members WHERE user_id = $1) ORDER BY e.id`, func(row pgx.Rows) expenseRow {
		var value expenseRow
		require.NoError(t, row.Scan(&value.ID, &value.GroupID, &value.Kind, &value.Description, &value.Currency, &value.TotalMinor, &value.DeletedAt))
		return value
	}, personID)

	snapshotValue.Payers = queryRows(t, pool, `SELECT p.expense_id, p.user_id, p.paid_minor FROM expense_payers p JOIN expenses e ON e.id = p.expense_id WHERE e.created_by_user_id = $1 OR e.group_id IN (SELECT group_id FROM group_members WHERE user_id = $1) ORDER BY p.expense_id, p.user_id`, func(row pgx.Rows) payerRow {
		var value payerRow
		require.NoError(t, row.Scan(&value.ExpenseID, &value.UserID, &value.PaidMinor))
		return value
	}, personID)

	snapshotValue.Shares = queryRows(t, pool, `SELECT s.expense_id, s.user_id, s.owed_minor FROM expense_shares s JOIN expenses e ON e.id = s.expense_id WHERE e.created_by_user_id = $1 OR e.group_id IN (SELECT group_id FROM group_members WHERE user_id = $1) ORDER BY s.expense_id, s.user_id`, func(row pgx.Rows) shareRow {
		var value shareRow
		require.NoError(t, row.Scan(&value.ExpenseID, &value.UserID, &value.OwedMinor))
		return value
	}, personID)

	snapshotValue.Conversions = queryRows(t, pool, `SELECT id, group_id, currency FROM currency_conversions WHERE created_by_user_id = $1 ORDER BY id`, func(row pgx.Rows) conversionRow {
		var value conversionRow
		require.NoError(t, row.Scan(&value.ID, &value.GroupID, &value.Currency))
		return value
	}, personID)

	snapshotValue.Identities = queryRows(t, pool, `SELECT id, user_id, provider, subject FROM sign_in_identities WHERE user_id = $1 ORDER BY id`, func(row pgx.Rows) identityRow {
		var value identityRow
		require.NoError(t, row.Scan(&value.ID, &value.UserID, &value.Provider, &value.Subject))
		return value
	}, personID)

	snapshotValue.Friendships = queryRows(t, pool, `SELECT user_low_id, user_high_id FROM friendships WHERE user_low_id = $1 OR user_high_id = $1 ORDER BY user_low_id, user_high_id`, func(row pgx.Rows) friendshipRow {
		var value friendshipRow
		require.NoError(t, row.Scan(&value.Low, &value.High))
		return value
	}, personID)

	return snapshotValue
}

func queryRows[T any](t *testing.T, pool *pgxpool.Pool, query string, scan func(pgx.Rows) T, args ...any) []T {
	t.Helper()

	rows, err := pool.Query(context.Background(), query, args...)
	require.NoError(t, err)
	defer rows.Close()

	values := make([]T, 0)
	for rows.Next() {
		values = append(values, scan(rows))
	}
	require.NoError(t, rows.Err())

	return values
}
