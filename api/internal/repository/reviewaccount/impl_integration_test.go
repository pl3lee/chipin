//go:build integration

package reviewaccount_test

import (
	"context"
	"fmt"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"sort"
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
	blockrepo "github.com/pl3lee/chipin/api/internal/repository/block"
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
	recurringservice "github.com/pl3lee/chipin/api/internal/service/recurring"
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
	recurring   *recurringservice.RecurringServiceImpl
	signIn      *identityrepo.SignInRepositoryImpl
}

// fixedRates answers every table with the one quote a JPY group needs.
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
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activities, people, groupRepository)
	recurringRepository := recurringrepo.NewRecurringRepository(queries, transactor, expenseRepository)
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activities, ledgerEntries)

	return &harness{
		pool:      pool,
		repo:      reviewaccountrepo.NewReviewAccountRepository(queries, transactor),
		signIn:    identityrepo.NewSignInRepository(queries, transactor),
		recurring: recurringservice.NewRecurringService(recurringRepository),
		groups:    groupservice.NewGroupService(groupRepository, people, balanceservice.NewBalanceService(ledgerEntries, nil), domainanalytics.Noop{}, blockrepo.NewBlockRepository(sqlc.New(pool))),
		expenses: expenseservice.NewExpenseService(
			expenseRepository, nil, nil,
			domainanalytics.Noop{}, blockrepo.NewBlockRepository(sqlc.New(pool)),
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

// signInPerson makes a real person with a Google identity.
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
	require.Empty(t, cmp.Diff(seed.Report{Groups: 3, Expenses: 20, Payments: 1, Comments: 4, Conversions: 2, Schedules: 1}, report))

	require.Equal(t, 3, h.count(t, `SELECT count(*) FROM groups`))
	require.Equal(t, 2, h.count(t, `SELECT count(*) FROM currency_conversions`))
	require.Equal(t, 1, h.count(t, `SELECT count(*) FROM recurring_schedules`))
	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM users WHERE created_by_user_id = $1 AND email IS NOT NULL`, person.ID))

	require.GreaterOrEqual(t, h.count(t, `SELECT count(*) FROM users WHERE created_by_user_id = $1`, person.ID), 4)
	require.Equal(t, 0, h.count(t, `SELECT count(*) FROM users u WHERE u.created_by_user_id = $1 AND EXISTS (SELECT 1 FROM sign_in_identities si WHERE si.user_id = u.id)`, person.ID))

	require.GreaterOrEqual(t, h.count(t, `SELECT count(*) FROM friendships WHERE user_low_id = $1 OR user_high_id = $1`, person.ID), 4)
	require.Equal(t, 2, h.count(t, `SELECT count(*) FROM expenses WHERE group_id IS NULL AND conversion_id IS NULL AND created_by_user_id = $1 AND deleted_at IS NULL`, person.ID))
	require.Equal(t, 5, h.count(t, `SELECT count(*) FROM expenses WHERE conversion_id IS NOT NULL`))
	require.Equal(t, 1, h.count(t, `SELECT count(*) FROM currency_conversions WHERE group_id IS NULL AND person_low_id = $1`, person.ID))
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
	unrelated := rowsMentioning(t, h.pool, other.ID)

	require.Greater(t, h.count(t, "SELECT count(*) FROM expenses WHERE conversion_id IS NOT NULL"), 0)

	before := snapshotAll(t, h.pool)
	dryRun, err := h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))
	require.Len(t, dryRun.Groups, 3)
	require.Len(t, dryRun.DirectExpenses, 2)
	require.Len(t, dryRun.DirectConversions, 1)
	require.GreaterOrEqual(t, len(dryRun.PlaceholderIDs), 4)
	require.Zero(t, dryRun.Activities)
	require.Equal(t, 3, h.count(t, "SELECT count(*) FROM groups WHERE created_by_user_id = $1", person.ID))

	plan, err := h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(dryRun, plan))

	require.Equal(t, 0, h.count(t, "SELECT count(*) FROM groups WHERE created_by_user_id = $1", person.ID))
	require.Equal(t, 0, h.count(t, "SELECT count(*) FROM expenses WHERE group_id IS NULL AND created_by_user_id = $1", person.ID))
	require.Equal(t, 0, h.count(t, "SELECT count(*) FROM expenses WHERE conversion_id IS NOT NULL"))
	require.Equal(t, 0, h.count(t, "SELECT count(*) FROM users WHERE created_by_user_id = $1", person.ID))
	require.Equal(t, 1, h.count(t, "SELECT count(*) FROM sign_in_identities WHERE user_id = $1", person.ID))

	require.Empty(t, cmp.Diff(unrelated, rowsMentioning(t, h.pool, other.ID)))

	require.Empty(t, cmp.Diff(person, h.ensurePerson(t)))
	report, err := seed.RunReview(context.Background(), h.deps(), person)
	require.NoError(t, err)
	require.Equal(t, 3, report.Groups)
}

func TestReviewAccountResetLeavesEveryTableEmptyExceptThePerson(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)

	before := tableCounts(t, h.pool)
	for _, table := range []string{"activities", "currency_conversions", "expense_comments", "expense_shares", "recurring_schedules"} {
		require.Positive(t, before[table], table)
	}

	_, err := h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})
	require.NoError(t, err)

	h.requireOnlyThePersonLeft(t, person)
	require.Equal(t, 1, h.count(t, "SELECT count(*) FROM users WHERE id = $1", person.ID))
}

// requireOnlyThePersonLeft fails on any row a complete reset should have taken,
// table by table.
func (h *harness) requireOnlyThePersonLeft(t *testing.T, person domainuser.User) {
	t.Helper()

	kept := map[string]int{"users": 1, "sign_in_identities": 1}
	after := tableCounts(t, h.pool)
	for _, table := range sortedKeys(after) {
		t.Logf("%-32s %d", table, after[table])
		if table == "goose_db_version" {
			continue
		}
		if want, ok := kept[table]; ok {
			require.Equal(t, want, after[table], table)
			continue
		}
		require.Equal(t, 0, after[table], "table %s still holds rows after a reset", table)
	}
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

	before := snapshotAll(t, h.pool)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})

	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, err, &refusal)
	require.Empty(t, cmp.Diff([]reviewaccountrepo.ResetGroup{{ID: shared.ID, Name: shared.Name}}, refusal.Groups))
	require.Contains(t, refusal.Error(), shared.ID.String())
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))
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

	before := snapshotAll(t, h.pool)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})

	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, err, &refusal)
	require.Len(t, refusal.DirectExpenses, 1)
	require.Equal(t, created.ID, refusal.DirectExpenses[0].ID)
	require.Contains(t, refusal.Error(), created.ID.String())
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))
}

func TestReviewAccountResetRefusesAGroupAFormerMemberDeletedTheirAccountIn(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)

	groups, err := h.groups.ListGroups(context.Background(), groupservice.ListGroupsInput{UserID: person.ID})
	require.NoError(t, err)
	shared := groups.Groups[0]
	former := h.memberOf(t, shared.ID, person.ID)

	_, err = h.pool.Exec(context.Background(),
		"UPDATE users SET email = NULL, avatar_url = '', deleted_at = now(), updated_at = now() WHERE id = $1", former)
	require.NoError(t, err)

	before := snapshotAll(t, h.pool)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})

	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, err, &refusal)
	require.Contains(t, refusal.Groups, reviewaccountrepo.ResetGroup{ID: shared.ID, Name: shared.Name})
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))

	_, err = h.pool.Exec(context.Background(), "DELETE FROM group_members WHERE group_id = $1 AND user_id = $2", shared.ID, former)
	require.NoError(t, err)

	before = snapshotAll(t, h.pool)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})
	require.ErrorAs(t, err, &refusal)
	require.Contains(t, refusal.Groups, reviewaccountrepo.ResetGroup{ID: shared.ID, Name: shared.Name})
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))
}

func TestReviewAccountResetRefusesAPlaceholderAnotherPersonIsFriendsWith(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)

	groups, err := h.groups.ListGroups(context.Background(), groupservice.ListGroupsInput{UserID: person.ID})
	require.NoError(t, err)
	placeholder := h.memberOf(t, groups.Groups[0].ID, person.ID)
	stranger := h.signInPerson(t, secondEmail, "Second Person")

	low, high := placeholder, stranger.ID
	if high.String() < low.String() {
		low, high = high, low
	}
	_, err = h.pool.Exec(context.Background(),
		"INSERT INTO friendships (user_low_id, user_high_id) VALUES ($1, $2)", low, high)
	require.NoError(t, err)

	before := snapshotAll(t, h.pool)
	_, err = h.repo.Reset(context.Background(), reviewaccountrepo.ResetInput{Apply: true})

	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, err, &refusal)
	require.Empty(t, cmp.Diff([]uuid.UUID{placeholder}, refusal.Placeholders))
	require.Contains(t, refusal.Error(), placeholder.String())
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))
}

func TestReviewAccountResetWaitsForASignInClaimAndThenRefuses(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	ctx := context.Background()

	email := "claim-" + newID(t).String() + "@example.com"
	placeholder, expenseID := h.claimablePerson(t, person, email)

	// A second transaction holds the same (provider, subject) uncommitted, so
	// the real sign-in claims the placeholder and then waits on the unique
	// index, which leaves its row lock in place for the reset to meet.
	blocker, err := h.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = blocker.Rollback(ctx) }()
	_, err = blocker.Exec(ctx, "INSERT INTO sign_in_identities (id, user_id, provider, subject, email, email_verified, email_authoritative, created_at, updated_at) VALUES ($1, $2, 'google', $3, $4, TRUE, FALSE, now(), now())",
		newID(t), person.ID, claimSubject(email), email)
	require.NoError(t, err)

	claimed := make(chan claimResult, 1)
	go func() { claimed <- h.claim(email) }()
	waitForABlockedStatement(t, h.pool)

	reset := make(chan resetResult, 1)
	go func() {
		plan, resetErr := h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
		reset <- resetResult{plan: plan, err: resetErr}
	}()
	select {
	case result := <-reset:
		t.Fatalf("the reset ran while the claim held the placeholder: %v", result.err)
	case <-time.After(300 * time.Millisecond):
	}

	require.NoError(t, blocker.Rollback(ctx))
	claim := <-claimed
	require.NoError(t, claim.err)
	require.Equal(t, placeholder, claim.user.ID)

	result := <-reset
	var refusal *reviewaccountrepo.ResetRefusal
	require.ErrorAs(t, result.err, &refusal)
	require.Contains(t, refusal.DirectExpenses, reviewaccountrepo.ResetDirectExpense{ID: expenseID, Description: directClaimDescription})

	after := snapshotAll(t, h.pool)
	_, err = h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
	require.ErrorAs(t, err, &refusal)
	require.Empty(t, cmp.Diff(after, snapshotAll(t, h.pool)))
}

func TestReviewAccountResetHoldsItsLocksSoAClaimMakesANewPerson(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	ctx := context.Background()

	email := "claim-" + newID(t).String() + "@example.com"
	placeholder, expenseID := h.claimablePerson(t, person, email)

	// Holding an activity the reset deletes makes it wait after every lock it
	// takes, with the placeholders locked and the plan already read.
	activityID := h.idOf(t, "SELECT a.id FROM activities a JOIN activity_recipients ar ON ar.activity_id = a.id JOIN users u ON u.id = ar.user_id WHERE u.created_by_user_id = $1 LIMIT 1", person.ID)
	blocker, err := h.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = blocker.Rollback(ctx) }()
	_, err = blocker.Exec(ctx, "SELECT id FROM activities WHERE id = $1 FOR UPDATE", activityID)
	require.NoError(t, err)

	reset := make(chan resetResult, 1)
	go func() {
		plan, resetErr := h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
		reset <- resetResult{plan: plan, err: resetErr}
	}()
	waitForABlockedStatement(t, h.pool)

	claimed := make(chan claimResult, 1)
	go func() { claimed <- h.claim(email) }()
	select {
	case claim := <-claimed:
		t.Fatalf("the claim ran while the reset held the placeholder: %v", claim.err)
	case <-time.After(300 * time.Millisecond):
	}

	require.NoError(t, blocker.Rollback(ctx))
	result := <-reset
	require.NoError(t, result.err)
	claim := <-claimed
	require.NoError(t, claim.err)
	require.NotEqual(t, placeholder, claim.user.ID)
	require.Equal(t, email, claim.user.Email)
	require.Equal(t, 1, h.count(t, "SELECT count(*) FROM sign_in_identities WHERE user_id = $1", claim.user.ID))
	require.Equal(t, 0, h.count(t, "SELECT count(*) FROM expenses WHERE id = $1", expenseID))
}

func TestReviewAccountResetHoldsItsPlaceholdersAgainstAnOutsideLink(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	ctx := context.Background()

	email := "claim-" + newID(t).String() + "@example.com"
	placeholder, _ := h.claimablePerson(t, person, email)
	other := h.signInPerson(t, secondEmail, "Second Person")

	activityID := h.idOf(t, "SELECT a.id FROM activities a JOIN activity_recipients ar ON ar.activity_id = a.id JOIN users u ON u.id = ar.user_id WHERE u.created_by_user_id = $1 LIMIT 1", person.ID)
	blocker, err := h.pool.Begin(ctx)
	require.NoError(t, err)
	defer func() { _ = blocker.Rollback(ctx) }()
	_, err = blocker.Exec(ctx, "SELECT id FROM activities WHERE id = $1 FOR UPDATE", activityID)
	require.NoError(t, err)

	reset := make(chan resetResult, 1)
	go func() {
		plan, resetErr := h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
		reset <- resetResult{plan: plan, err: resetErr}
	}()
	waitForABlockedStatement(t, h.pool)

	// Another person's row pointing at the placeholder takes only a key-share
	// through its foreign key, so it must still wait for the reset.
	low, high := placeholder, other.ID
	if high.String() < low.String() {
		low, high = high, low
	}
	linked := make(chan error, 1)
	go func() {
		_, linkErr := h.pool.Exec(context.Background(), "INSERT INTO friendships (user_low_id, user_high_id) VALUES ($1, $2)", low, high)
		linked <- linkErr
	}()
	select {
	case err := <-linked:
		t.Fatalf("a friendship with the placeholder went through while the reset held it: %v", err)
	case <-time.After(300 * time.Millisecond):
	}

	require.NoError(t, blocker.Rollback(ctx))
	require.NoError(t, (<-reset).err)

	linkErr := <-linked
	require.Error(t, linkErr)
	require.ErrorContains(t, linkErr, "violates foreign key constraint")
}

const directClaimDescription = "Dinner with the direct friend"

// claimablePerson makes a placeholder named only by a claim's address: no group,
// one direct expense with the review person.
func (h *harness) claimablePerson(t *testing.T, person domainuser.User, email string) (uuid.UUID, uuid.UUID) {
	t.Helper()

	ctx := context.Background()
	placeholder := newID(t)
	_, err := h.pool.Exec(ctx,
		"INSERT INTO users (id, email, name, created_by_user_id, created_at, updated_at) VALUES ($1, $2, 'Direct Friend', $3, now(), now())",
		placeholder, email, person.ID)
	require.NoError(t, err)

	low, high := placeholder, person.ID
	if high.String() < low.String() {
		low, high = high, low
	}
	_, err = h.pool.Exec(ctx, "INSERT INTO friendships (user_low_id, user_high_id) VALUES ($1, $2)", low, high)
	require.NoError(t, err)

	created, err := h.expenses.CreateExpense(ctx, expenseservice.CreateExpenseInput{
		Actor: person,
		Expense: domainexpense.Input{
			Kind: domainexpense.KindExpense, Description: directClaimDescription,
			Category: "dining", Currency: "USD", TotalMinor: 6000, Date: time.Now().UTC(),
			Payers: []domainexpense.Payer{{Person: person, PaidMinor: 6000}},
			Split: domainexpense.SplitInput{Method: "equal", Participants: []domainexpense.Participant{
				{PersonID: person.ID},
				{PersonID: placeholder},
			}},
		},
	})
	require.NoError(t, err)

	return placeholder, created.ID
}

type claimResult struct {
	user domainuser.User
	err  error
}

// claim signs in with the real identity service, the way Google would with the
// placeholder's address.
func (h *harness) claim(email string) claimResult {
	now := time.Now().UTC()
	resolved, err := h.signIn.ResolveSignIn(context.Background(), domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:            uuid.Must(uuid.NewV7()),
			Provider:      domainidentity.ProviderGoogle,
			Subject:       claimSubject(email),
			Email:         email,
			EmailVerified: true,
			CreatedAt:     now,
			UpdatedAt:     now,
		},
		NewUser: domainuser.User{
			ID:              uuid.Must(uuid.NewV7()),
			Name:            "Claimed Person",
			DefaultCurrency: "USD",
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})

	return claimResult{user: resolved.User, err: err}
}

func claimSubject(email string) string {
	return "google-claim-" + email
}

type resetResult struct {
	plan reviewaccountrepo.ResetPlan
	err  error
}

// waitForABlockedStatement waits until a statement in this test's database is
// waiting for a lock, so a test can act while it is held.
func waitForABlockedStatement(t *testing.T, pool *pgxpool.Pool) {
	t.Helper()

	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var blocked int
		require.NoError(t, pool.QueryRow(context.Background(),
			"SELECT count(*) FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid WHERE NOT l.granted AND a.datname = current_database()").Scan(&blocked))
		if blocked > 0 {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}

	t.Fatal("no statement blocked in time")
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

// memberOf finds a placeholder the person made in one of their groups.
func (h *harness) memberOf(t *testing.T, groupID uuid.UUID, personID uuid.UUID) uuid.UUID {
	t.Helper()

	var id uuid.UUID
	require.NoError(t, h.pool.QueryRow(context.Background(),
		"SELECT u.id FROM users u JOIN group_members gm ON gm.user_id = u.id WHERE gm.group_id = $1 AND u.id <> $2 AND u.created_by_user_id = $2 ORDER BY u.id LIMIT 1",
		groupID, personID).Scan(&id))

	return id
}

// snapshotAll reads every public table.
func snapshotAll(t *testing.T, pool *pgxpool.Pool) map[string][]string {
	t.Helper()

	tables := tableNames(t, pool)
	snapshot := make(map[string][]string, len(tables))
	for _, table := range tables {
		snapshot[table] = queryRows(t, pool, fmt.Sprintf("SELECT to_jsonb(t)::text FROM %q t ORDER BY 1", table), func(row pgx.Rows) string {
			var value string
			require.NoError(t, row.Scan(&value))
			return value
		})
	}

	return snapshot
}

// rowsMentioning reads the rows of every table that name one person.
func rowsMentioning(t *testing.T, pool *pgxpool.Pool, id uuid.UUID) map[string][]string {
	t.Helper()

	tables := tableNames(t, pool)
	snapshot := make(map[string][]string, len(tables))
	for _, table := range tables {
		snapshot[table] = queryRows(t, pool, fmt.Sprintf("SELECT to_jsonb(t)::text FROM %q t WHERE to_jsonb(t)::text LIKE $1 ORDER BY 1", table), func(row pgx.Rows) string {
			var value string
			require.NoError(t, row.Scan(&value))
			return value
		}, "%"+id.String()+"%")
	}

	return snapshot
}

func tableCounts(t *testing.T, pool *pgxpool.Pool) map[string]int {
	t.Helper()

	counts := make(map[string]int)
	for _, table := range tableNames(t, pool) {
		var count int
		require.NoError(t, pool.QueryRow(context.Background(), fmt.Sprintf("SELECT count(*) FROM %q", table)).Scan(&count))
		counts[table] = count
	}

	return counts
}

func tableNames(t *testing.T, pool *pgxpool.Pool) []string {
	t.Helper()

	return queryRows(t, pool,
		"SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name",
		func(row pgx.Rows) string {
			var value string
			require.NoError(t, row.Scan(&value))
			return value
		})
}

func sortedKeys[T any](values map[string]T) []string {
	keys := make([]string, 0, len(values))
	for key := range values {
		keys = append(keys, key)
	}
	sort.Strings(keys)

	return keys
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

func TestReviewAccountResetTakesUndoneConversionsDeletedExpensesArchivedGroupsAndStoppedSchedules(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	ctx := context.Background()

	directConversion := h.idOf(t, "SELECT id FROM currency_conversions WHERE group_id IS NULL")
	groupConversion := h.idOf(t, "SELECT id FROM currency_conversions WHERE group_id IS NOT NULL")
	_, err := h.conversions.Delete(ctx, conversionservice.DeleteInput{Actor: person, ConversionID: directConversion})
	require.NoError(t, err)
	_, err = h.conversions.Delete(ctx, conversionservice.DeleteInput{Actor: person, ConversionID: groupConversion})
	require.NoError(t, err)

	expenseID := h.idOf(t, "SELECT e.id FROM expenses e JOIN groups g ON g.id = e.group_id WHERE g.name = 'Sunset apartment' AND e.kind = 'expense' AND e.deleted_at IS NULL AND e.recurring_schedule_id IS NULL LIMIT 1")
	_, err = h.expenses.DeleteExpense(ctx, expenseservice.DeleteExpenseInput{Actor: person, ExpenseID: expenseID})
	require.NoError(t, err)
	commentID := h.idOf(t, "SELECT c.id FROM expense_comments c JOIN expenses e ON e.id = c.expense_id WHERE c.deleted_at IS NULL AND e.deleted_at IS NULL LIMIT 1")
	commentExpenseID := h.idOf(t, "SELECT expense_id FROM expense_comments WHERE id = $1", commentID)
	require.NoError(t, h.expenses.DeleteComment(ctx, expenseservice.DeleteCommentInput{Actor: person, ExpenseID: commentExpenseID, CommentID: commentID}))

	archived := h.idOf(t, "SELECT id FROM groups WHERE name = 'Kyoto trip'")
	_, err = h.groups.SetArchived(ctx, groupservice.SetArchivedInput{UserID: person.ID, GroupID: archived, Archived: true})
	require.NoError(t, err)
	scheduleID := h.idOf(t, "SELECT id FROM recurring_schedules")
	_, err = h.recurring.StopSchedule(ctx, recurringservice.StopScheduleInput{ActorID: person.ID, ScheduleID: scheduleID})
	require.NoError(t, err)

	require.Equal(t, 2, h.count(t, "SELECT count(*) FROM currency_conversions WHERE deleted_at IS NOT NULL"))
	require.Positive(t, h.count(t, "SELECT count(*) FROM expenses WHERE deleted_at IS NOT NULL"))
	require.Positive(t, h.count(t, "SELECT count(*) FROM expense_comments WHERE deleted_at IS NOT NULL"))
	require.Equal(t, 1, h.count(t, "SELECT count(*) FROM groups WHERE archived_at IS NOT NULL"))
	require.Equal(t, 1, h.count(t, "SELECT count(*) FROM recurring_schedules WHERE stopped_at IS NOT NULL"))

	plan, err := h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
	require.NoError(t, err)
	require.Len(t, plan.DirectConversions, 1)
	require.Len(t, plan.Groups, 3)

	h.requireOnlyThePersonLeft(t, person)

	report, err := seed.RunReview(ctx, h.deps(), person)
	require.NoError(t, err)
	require.Equal(t, 3, report.Groups)
}

func TestReviewAccountResetRefusesToLeaveTheReviewPersonsOwnDataBehind(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	ctx := context.Background()

	// A group the person made that no longer has their membership row is not in
	// the plan, so the reset cannot take it: it must refuse rather than commit
	// the rest and leave the group behind.
	_, err := h.pool.Exec(ctx,
		"INSERT INTO groups (id, name, kind, default_currency, invite_token, created_by_user_id, created_at, updated_at) VALUES ($1, 'Left behind', 'other', 'USD', $2, $3, now(), now())",
		newID(t), "left-behind-"+newID(t).String(), person.ID)
	require.NoError(t, err)

	before := snapshotAll(t, h.pool)
	_, err = h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
	require.ErrorContains(t, err, "would leave data behind")
	require.ErrorContains(t, err, "groups=1")
	require.Empty(t, cmp.Diff(before, snapshotAll(t, h.pool)))
}

func TestReviewAccountResetTakesThePersonsReceiptsAndAgentConnections(t *testing.T) {
	t.Parallel()

	h := newHarness(t)
	person, _ := h.seedReview(t)
	ctx := context.Background()

	expenseID := h.idOf(t, "SELECT e.id FROM expenses e WHERE e.group_id IS NOT NULL AND e.receipt_path IS NULL LIMIT 1")
	_, err := h.pool.Exec(ctx, "UPDATE expenses SET receipt_path = 'receipt.png' WHERE id = $1", expenseID)
	require.NoError(t, err)
	clientID := "cic_" + newID(t).String()
	_, err = h.pool.Exec(ctx,
		"INSERT INTO oauth_clients (id, kind, name, redirect_uris, grant_types, issued_at) VALUES ($1, 'registered', 'Claude Code', '{https://claude.ai/callback}', '{authorization_code,refresh_token}', now())",
		clientID)
	require.NoError(t, err)
	_, err = h.pool.Exec(ctx,
		"INSERT INTO oauth_grants (id, user_id, client_id, scope, created_at) VALUES ($1, $2, $3, 'api.read api.write', now())",
		newID(t), person.ID, clientID)
	require.NoError(t, err)

	dryRun, err := h.repo.Reset(ctx, reviewaccountrepo.ResetInput{})
	require.NoError(t, err)
	require.Equal(t, []string{"receipt.png"}, dryRun.ReceiptPaths)
	require.Equal(t, 1, dryRun.AgentConnections)
	require.Equal(t, 1, h.count(t, "SELECT count(*) FROM oauth_grants"))

	applied, err := h.repo.Reset(ctx, reviewaccountrepo.ResetInput{Apply: true})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(dryRun, applied))
	require.Equal(t, 1, applied.AgentConnections)
	require.Equal(t, 0, h.count(t, "SELECT count(*) FROM oauth_grants"))

	// A client is the app asking for access, not the person's data: the reset takes
	// the person's connection and leaves the registration alone.
	_, err = h.pool.Exec(context.Background(), "DELETE FROM oauth_clients")
	require.NoError(t, err)

	h.requireOnlyThePersonLeft(t, person)
}

// idOf reads one uuid a test needs to name a row it soft deleted.
func (h *harness) idOf(t *testing.T, query string, args ...any) uuid.UUID {
	t.Helper()

	var id uuid.UUID
	require.NoError(t, h.pool.QueryRow(context.Background(), query, args...).Scan(&id))

	return id
}
