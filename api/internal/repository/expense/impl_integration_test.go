//go:build integration
// +build integration

package expense_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	expenserepo "github.com/pl3lee/chipin/api/internal/repository/expense"
	grouprepo "github.com/pl3lee/chipin/api/internal/repository/group"
	peoplerepo "github.com/pl3lee/chipin/api/internal/repository/people"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

type fixture struct {
	pool       *pgxpool.Pool
	queries    *sqlc.Queries
	repository *expenserepo.ExpenseRepositoryImpl
	alex       domainuser.User
	sam        domainuser.User
	grandma    domainuser.User
	groupID    uuid.UUID
	now        time.Time
}

func newFixture(t *testing.T) *fixture {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activities := activityrepo.NewActivityRepository(queries, transactor)
	repository := expenserepo.NewExpenseRepository(queries, transactor, activities, peoplerepo.NewPeopleRepository(queries, transactor), grouprepo.NewGroupRepository(queries, transactor, activities))
	now := time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)

	alex := createUser(t, queries, "Alex Rivera", "alex@example.com", now)
	sam := createUser(t, queries, "Sam Chen", "sam@example.com", now)
	grandma := createUser(t, queries, "Grandma", "", now)

	groupID := mustV7(t)
	_, err := queries.CreateGroup(context.Background(), sqlc.CreateGroupParams{
		ID:              pgtypeUUID(groupID),
		Name:            "Home",
		Kind:            "home",
		DefaultCurrency: "USD",
		SimplifyDebts:   true,
		InviteToken:     "invite-" + groupID.String(),
		CreatedByUserID: pgtypeUUID(alex.ID),
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)
	for _, person := range []domainuser.User{alex, sam} {
		_, err := queries.AddGroupMember(context.Background(), sqlc.AddGroupMemberParams{
			GroupID:  pgtypeUUID(groupID),
			UserID:   pgtypeUUID(person.ID),
			JoinedAt: pgtypeTimestamptz(now),
		})
		require.NoError(t, err)
	}

	return &fixture{pool: pool, queries: queries, repository: repository, alex: alex, sam: sam, grandma: grandma, groupID: groupID, now: now}
}

func createUser(t *testing.T, queries *sqlc.Queries, name, email string, now time.Time) domainuser.User {
	t.Helper()

	id := mustV7(t)
	subject := ""
	if email != "" {
		subject = "google-" + id.String()
	}
	_, err := queries.CreateUser(context.Background(), sqlc.CreateUserParams{
		ID:              pgtypeUUID(id),
		Email:           pgtypeText(email),
		Name:            name,
		DefaultCurrency: "USD",
		CreatedAt:       pgtypeTimestamptz(now),
		UpdatedAt:       pgtypeTimestamptz(now),
	})
	require.NoError(t, err)

	if subject != "" {
		_, identityErr := queries.CreateSignInIdentity(context.Background(), sqlc.CreateSignInIdentityParams{
			ID:            pgtypeUUID(mustV7(t)),
			UserID:        pgtypeUUID(id),
			Provider:      "google",
			Subject:       subject,
			Email:         pgtypeText(email),
			EmailVerified: true,
			CreatedAt:     pgtypeTimestamptz(now),
			UpdatedAt:     pgtypeTimestamptz(now),
		})
		require.NoError(t, identityErr)
	}

	return domainuser.User{ID: id, Email: email, HasIdentity: true, Name: name, DefaultCurrency: "USD"}
}

func (f *fixture) groupExpense(t *testing.T, date time.Time, total int64, paidBy domainuser.User) domainexpense.Expense {
	t.Helper()

	half := total / 2
	return domainexpense.Expense{
		ID:          mustV7(t),
		Kind:        domainexpense.KindExpense,
		GroupID:     f.groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  total,
		SplitMethod: domainsplit.MethodEqual,
		Date:        date,
		Notes:       "with friends",
		Payers: []domainexpense.Payer{{
			Person:    paidBy,
			PaidMinor: total,
		}},
		Shares: []domainexpense.Share{
			{Person: f.alex, OwedMinor: total - half},
			{Person: f.sam, OwedMinor: half},
		},
		CreatedBy: f.alex,
		UpdatedBy: f.alex,
		CreatedAt: f.now,
		UpdatedAt: f.now,
	}
}

func (f *fixture) createActivity(t *testing.T, kind domainactivity.Kind, expense domainexpense.Expense, actor domainuser.User, groupID uuid.UUID, recipients []uuid.UUID) domainactivity.NewActivity {
	t.Helper()

	total := expense.TotalMinor

	return domainactivity.NewActivity{
		ID:          mustV7(t),
		ActorUserID: actor.ID,
		Kind:        kind,
		GroupID:     groupID,
		ExpenseID:   expense.ID,
		Payload: domainactivity.Payload{
			ExpenseDescription: expense.Description,
			TotalMinor:         &total,
			Currency:           expense.Currency.String(),
		},
		Recipients: recipients,
		CreatedAt:  f.now,
	}
}

func TestCreateGroupExpense(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)

	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	require.Equal(t, input.ID, created.ID)
	require.Equal(t, "Home", created.GroupName)
	require.Equal(t, int64(8420-4210), created.MyEffectMinor)
	require.Equal(t, 0, created.CommentCount)
	require.Equal(t, "Alex Rivera", created.CreatedBy.Name)
	require.Len(t, created.Payers, 1)
	require.Len(t, created.Shares, 2)
	require.Equal(t, []shareView{{f.alex.ID, 4210, ""}, {f.sam.ID, 4210, ""}}, viewShares(created.Shares))

	samView, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.sam.ID, ExpenseID: input.ID})
	require.NoError(t, err)
	require.Equal(t, int64(-4210), samView.MyEffectMinor)
	require.Equal(t, "Sam Chen", samView.Shares[1].Person.Name)

	_, err = f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.grandma.ID, ExpenseID: input.ID})
	require.ErrorIs(t, err, domainexpense.ErrExpenseNotFound)
}

func TestCreateRecurringExpenseStoresScheduleWithExpense(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	schedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         domainexpense.RepeatMonthly,
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         f.now,
	}

	created, err := f.repository.CreateExpense(ctx, input, schedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, created.Repeat)
	require.Equal(t, schedule.ID, created.RecurringScheduleID)

	var linked uuid.UUID
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT recurring_schedule_id FROM expenses WHERE id = $1", input.ID).Scan(&linked))
	require.Equal(t, schedule.ID, linked)
	require.Equal(t, time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, pgtypeUUID(schedule.ID)))
}

func TestCreateExpenseRollsBackWhenScheduleFails(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	schedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         "hourly",
		NextDate:          f.now,
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         f.now,
	}

	_, err := f.repository.CreateExpense(ctx, input, schedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.Error(t, err)

	var expenses int
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT count(*) FROM expenses WHERE id = $1", input.ID).Scan(&expenses))
	require.Zero(t, expenses)

	var schedules int
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT count(*) FROM recurring_schedules WHERE id = $1", schedule.ID).Scan(&schedules))
	require.Zero(t, schedules)

	var activities int
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT count(*) FROM activities WHERE expense_id = $1", input.ID).Scan(&activities))
	require.Zero(t, activities)
}

func TestCreateDirectExpenseBefriendsPeople(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 2000, f.alex)
	input.GroupID = uuid.Nil
	input.Payers[0].Person = f.alex
	input.Shares = []domainexpense.Share{{Person: f.alex, OwedMinor: 1000}, {Person: f.grandma, OwedMinor: 1000}}

	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, uuid.Nil, []uuid.UUID{f.grandma.ID}))
	require.NoError(t, err)
	require.Equal(t, uuid.Nil, created.GroupID)
	require.Equal(t, "", created.GroupName)

	var friends int
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT count(*) FROM friendships WHERE user_low_id = LEAST($1::uuid, $2::uuid) AND user_high_id = GREATEST($1::uuid, $2::uuid)",
		f.alex.ID, f.grandma.ID,
	).Scan(&friends))
	require.Equal(t, 1, friends)

	_, err = f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.grandma.ID, ExpenseID: input.ID})
	require.NoError(t, err)
	_, err = f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.sam.ID, ExpenseID: input.ID})
	require.ErrorIs(t, err, domainexpense.ErrExpenseNotFound)
}

func TestListExpensesFiltersAndCursor(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	older := f.groupExpense(t, time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), 3000, f.alex)
	older.Description = "Uber ride"
	older.Category = domaincategory.Taxi
	middle := f.groupExpense(t, time.Date(2026, time.November, 10, 0, 0, 0, 0, time.UTC), 4000, f.sam)
	middle.Description = "Groceries"
	middle.Category = domaincategory.Groceries
	newest := f.groupExpense(t, time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC), 5000, f.sam)
	newest.Description = "Sushi dinner"
	newest.Category = domaincategory.Dining
	direct := f.groupExpense(t, time.Date(2026, time.November, 15, 0, 0, 0, 0, time.UTC), 1000, f.alex)
	direct.GroupID = uuid.Nil
	direct.Description = "Coffee"
	direct.Category = domaincategory.Coffee
	direct.Shares = []domainexpense.Share{{Person: f.alex, OwedMinor: 500}, {Person: f.grandma, OwedMinor: 500}}

	for _, input := range []domainexpense.Expense{older, middle, newest, direct} {
		groupID := input.GroupID
		record := f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, groupID, []uuid.UUID{f.sam.ID})
		_, err := f.repository.CreateExpense(ctx, input, nil, record)
		require.NoError(t, err)
	}
	_, err := f.repository.CreateComment(ctx, domainexpense.NewComment{
		ID: mustV7(t), ExpenseID: newest.ID, AuthorID: f.sam.ID, Body: "thanks!", CreatedAt: f.now,
	}, f.createActivity(t, domainactivity.KindCommentAdded, newest, f.sam, f.groupID, []uuid.UUID{f.alex.ID}))
	require.NoError(t, err)

	page, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, Limit: 2})
	require.NoError(t, err)
	require.Len(t, page.Expenses, 2)
	require.Equal(t, []string{"Sushi dinner", "Coffee"}, []string{page.Expenses[0].Description, page.Expenses[1].Description})
	require.NotNil(t, page.NextCursor)
	require.Equal(t, 1, page.Expenses[0].CommentCount)

	nextPage, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, Limit: 2, Cursor: page.NextCursor})
	require.NoError(t, err)
	require.Equal(t, []string{"Groceries", "Uber ride"}, []string{nextPage.Expenses[0].Description, nextPage.Expenses[1].Description})
	require.Nil(t, nextPage.NextCursor)

	byCategory, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, Category: domaincategory.Dining, Limit: 10})
	require.NoError(t, err)
	require.Len(t, byCategory.Expenses, 1)
	require.Equal(t, "Sushi dinner", byCategory.Expenses[0].Description)

	bySearch, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, Search: "groc", Limit: 10})
	require.NoError(t, err)
	require.Len(t, bySearch.Expenses, 1)
	require.Equal(t, "Groceries", bySearch.Expenses[0].Description)

	byPerson, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, PersonID: f.grandma.ID, Limit: 10})
	require.NoError(t, err)
	require.Len(t, byPerson.Expenses, 1)
	require.Equal(t, "Coffee", byPerson.Expenses[0].Description)

	byGroup, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, GroupID: f.groupID, Limit: 10})
	require.NoError(t, err)
	require.Len(t, byGroup.Expenses, 3)

	byDates, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{
		ActorUserID: f.alex.ID, Limit: 10,
		FromDate: time.Date(2026, time.November, 5, 0, 0, 0, 0, time.UTC),
		ToDate:   time.Date(2026, time.November, 16, 0, 0, 0, 0, time.UTC),
	})
	require.NoError(t, err)
	require.Equal(t, []string{"Coffee", "Groceries"}, []string{byDates.Expenses[0].Description, byDates.Expenses[1].Description})
}

func TestUpdateExpenseReplacesRowsAndRecordsActivity(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	updated := created
	updated.Description = "Dinner at Lupa (split by percent)"
	updated.TotalMinor = 10000
	updated.SplitMethod = domainsplit.MethodPercent
	updated.Payers = []domainexpense.Payer{{Person: f.sam, PaidMinor: 10000}}
	updated.Shares = []domainexpense.Share{
		{Person: f.alex, OwedMinor: 3000, Value: "30"},
		{Person: f.sam, OwedMinor: 7000, Value: "70"},
	}
	updated.UpdatedBy = f.sam
	updated.UpdatedAt = f.now.Add(time.Hour)
	changed := domainexpense.ChangedFields(created, updated)
	record := f.createActivity(t, domainactivity.KindExpenseUpdated, updated, f.sam, f.groupID, []uuid.UUID{f.alex.ID})
	record.Payload.ChangedFields = changed

	result, err := f.repository.UpdateExpense(ctx, updated, nil, record)
	require.NoError(t, err)
	require.Equal(t, updated.Description, result.Description)
	require.Equal(t, []shareView{{f.alex.ID, 3000, "30"}, {f.sam.ID, 7000, "70"}}, viewShares(result.Shares))
	require.Equal(t, []payerView{{f.sam.ID, 10000}}, viewPayers(result.Payers))
	require.Equal(t, int64(3000), result.MyEffectMinor)
	require.Equal(t, "Sam Chen", result.UpdatedBy.Name)

	activities := readActivities(t, f.pool, created.ID)
	require.Len(t, activities, 2)
	require.Equal(t, string(domainactivity.KindExpenseCreated), activities[0].Kind)
	require.Equal(t, string(domainactivity.KindExpenseUpdated), activities[1].Kind)
	require.Equal(t, []string{"description", "amount", "payers", "split"}, activities[1].ChangedFields)
}

func TestUpdateExpenseRejectsStaleExpectedUpdatedAt(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	stale := created.UpdatedAt.Add(time.Hour)
	changed := created
	changed.Description = "Should not be written"
	changed.UpdatedAt = f.now.Add(2 * time.Hour)
	record := f.createActivity(t, domainactivity.KindExpenseUpdated, changed, f.alex, f.groupID, []uuid.UUID{f.sam.ID})
	_, err = f.repository.UpdateExpense(ctx, changed, &stale, record)
	require.ErrorIs(t, err, domainexpense.ErrExpenseChanged)

	reloaded, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID, IncludeDeleted: true})
	require.NoError(t, err)
	require.Equal(t, created.Description, reloaded.Description)
	require.True(t, reloaded.UpdatedAt.Equal(created.UpdatedAt))
}

func TestUpdateExpenseAcceptsCurrentExpectedUpdatedAt(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	changed := created
	changed.Description = "Written with the current stamp"
	changed.UpdatedAt = f.now.Add(2 * time.Hour)
	record := f.createActivity(t, domainactivity.KindExpenseUpdated, changed, f.alex, f.groupID, []uuid.UUID{f.sam.ID})
	result, err := f.repository.UpdateExpense(ctx, changed, &created.UpdatedAt, record)
	require.NoError(t, err)
	require.Equal(t, "Written with the current stamp", result.Description)
}

func TestUpdateExpenseAdvancesTheVersionPastAProposedTimestamp(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	proposed := f.now.Add(time.Hour)
	first := created
	first.Description = "First write"
	first.UpdatedAt = proposed
	firstSaved, err := f.repository.UpdateExpense(ctx, first, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, first, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, firstSaved.UpdatedAt.Equal(proposed), "%v != %v", firstSaved.UpdatedAt, proposed)

	second := firstSaved
	second.Description = "Second write"
	second.UpdatedAt = proposed
	secondSaved, err := f.repository.UpdateExpense(ctx, second, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, second, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	undo := created
	undo.UpdatedAt = f.now.Add(3 * time.Hour)
	_, err = f.repository.UpdateExpense(ctx, undo, &firstSaved.UpdatedAt, f.createActivity(t, domainactivity.KindExpenseUpdated, undo, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.ErrorIs(t, err, domainexpense.ErrExpenseChanged)
	require.True(t, secondSaved.UpdatedAt.After(firstSaved.UpdatedAt), "%v is not after %v", secondSaved.UpdatedAt, firstSaved.UpdatedAt)

	reloaded, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID, IncludeDeleted: true})
	require.NoError(t, err)
	require.Equal(t, "Second write", reloaded.Description)
}

func TestRestoreExpenseAdvancesTheVersionPastAProposedTimestamp(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	proposed := f.now.Add(time.Hour)
	deleted, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: proposed, UpdatedAt: proposed,
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, deleted.UpdatedAt.Equal(proposed), "%v != %v", deleted.UpdatedAt, proposed)

	restored, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: proposed,
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, restored.UpdatedAt.After(deleted.UpdatedAt), "%v is not after %v", restored.UpdatedAt, deleted.UpdatedAt)
}

func TestItemClaimAdvancesTheVersionPastAProposedTimestamp(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	itemID := mustV7(t)
	input := domainexpense.Expense{
		ID: mustV7(t), Kind: domainexpense.KindExpense, GroupID: f.groupID, Description: "Dinner",
		Category: domaincategory.Dining, Currency: domainmoney.Currency("USD"), TotalMinor: 100,
		SplitMethod: domainsplit.MethodItemized, Date: f.now,
		Payers:    []domainexpense.Payer{{Person: f.alex, PaidMinor: 100}},
		Shares:    []domainexpense.Share{{Person: f.alex, OwedMinor: 100}},
		Items:     []domainexpense.Item{{ID: itemID, Name: "Wine", AmountMinor: 100}},
		CreatedBy: f.alex, UpdatedBy: f.alex, CreatedAt: f.now, UpdatedAt: f.now,
	}
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	proposed := f.now.Add(time.Hour)
	claimed, err := f.repository.SetItemClaim(ctx, domainexpense.ItemClaim{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, ItemID: itemID, PersonID: f.alex.ID, Claim: true, UpdatedAt: proposed,
	}, f.createActivity(t, domainactivity.KindItemClaimed, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, claimed.UpdatedAt.Equal(proposed), "%v != %v", claimed.UpdatedAt, proposed)

	unclaimed, err := f.repository.SetItemClaim(ctx, domainexpense.ItemClaim{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, ItemID: itemID, PersonID: f.alex.ID, Claim: false, UpdatedAt: proposed,
	}, f.createActivity(t, domainactivity.KindItemUnclaimed, claimed, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, unclaimed.UpdatedAt.After(claimed.UpdatedAt), "%v is not after %v", unclaimed.UpdatedAt, claimed.UpdatedAt)
}

func TestSetExpenseReceiptKeepsTheVersionAndLeavesTheEditUndoable(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	edited := created
	edited.Description = "Dinner at Lupa, edited"
	edited.UpdatedAt = f.now.Add(time.Hour)
	editedSaved, err := f.repository.UpdateExpense(ctx, edited, &created.UpdatedAt, f.createActivity(t, domainactivity.KindExpenseUpdated, edited, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, "Dinner at Lupa, edited", editedSaved.Description)

	first, err := f.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: f.sam.ID, ExpenseID: created.ID, Path: created.ID.String() + "-a.png", ContentType: "image/png",
	})
	require.NoError(t, err)
	require.Equal(t, created.ID.String()+"-a.png", first.ReceiptPath)
	require.True(t, first.UpdatedAt.Equal(editedSaved.UpdatedAt), "%v != %v", first.UpdatedAt, editedSaved.UpdatedAt)
	require.Equal(t, editedSaved.UpdatedBy.ID, first.UpdatedBy.ID)

	replaced, err := f.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: f.sam.ID, ExpenseID: created.ID, Path: created.ID.String() + "-b.png", ContentType: "image/png",
	})
	require.NoError(t, err)
	require.NotEqual(t, first.ReceiptPath, replaced.ReceiptPath)
	require.True(t, replaced.UpdatedAt.Equal(editedSaved.UpdatedAt), "%v != %v", replaced.UpdatedAt, editedSaved.UpdatedAt)

	revert := created
	revert.UpdatedAt = f.now.Add(2 * time.Hour)
	undone, err := f.repository.UpdateExpense(ctx, revert, &editedSaved.UpdatedAt, f.createActivity(t, domainactivity.KindExpenseUpdated, revert, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, created.Description, undone.Description)
	require.Equal(t, replaced.ReceiptPath, undone.ReceiptPath)
	require.Equal(t, replaced.ReceiptContentType, undone.ReceiptContentType)
}

func TestSetExpenseReceiptLeavesTheStoredReceiptWhenTheActorCannotReadIt(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	stored, err := f.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: f.sam.ID, ExpenseID: created.ID, Path: created.ID.String() + "-a.png", ContentType: "image/png",
	})
	require.NoError(t, err)
	require.Equal(t, created.ID.String()+"-a.png", stored.ReceiptPath)

	_, err = f.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: f.grandma.ID, ExpenseID: created.ID, Path: created.ID.String() + "-b.pdf", ContentType: "application/pdf",
	})
	require.ErrorIs(t, err, domainexpense.ErrExpenseNotFound)

	unchanged, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID})
	require.NoError(t, err)
	require.Equal(t, created.ID.String()+"-a.png", unchanged.ReceiptPath)
	require.Equal(t, "image/png", unchanged.ReceiptContentType)
}

func TestSetExpenseReceiptAnswersTheCompleteExpense(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	input.LetPeopleClaimItems = true
	schedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         domainexpense.RepeatMonthly,
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         f.now,
	}
	created, err := f.repository.CreateExpense(ctx, input, schedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, created.Repeat)

	receipted, err := f.repository.SetExpenseReceipt(ctx, domainexpense.ReceiptUpdate{
		ActorUserID: f.sam.ID, ExpenseID: created.ID, Path: created.ID.String() + "-r.png", ContentType: "image/png",
	})
	require.NoError(t, err)
	require.True(t, receipted.HasReceipt())
	require.Equal(t, domainexpense.RepeatMonthly, receipted.Repeat)
	require.Equal(t, schedule.ID, receipted.RecurringScheduleID)
	require.True(t, receipted.LetPeopleClaimItems)
	require.Len(t, receipted.Payers, 1)
	require.Len(t, receipted.Shares, 2)
	require.Equal(t, "Dinner at Lupa", receipted.Description)
}

func TestUpdateExpenseReschedulesRecurringTemplate(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, template, nil, f.createActivity(t, domainactivity.KindExpenseCreated, template, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	schedule, err := f.queries.CreateRecurringSchedule(ctx, sqlc.CreateRecurringScheduleParams{
		ID:                pgtypeUUID(mustV7(t)),
		TemplateExpenseID: pgtypeUUID(created.ID),
		Frequency:         "monthly",
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   pgtypeUUID(f.alex.ID),
		CreatedAt:         pgtypeTimestamptz(f.now),
	})
	require.NoError(t, err)

	renamed := created
	renamed.Repeat = domainexpense.RepeatMonthly
	renamed.Description = "Rent"
	renamed.UpdatedAt = f.now.Add(time.Hour)
	_, err = f.repository.UpdateExpense(ctx, renamed, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, renamed, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, schedule.NextDate, readNextDate(t, f.pool, schedule.ID))

	movedDate := created
	movedDate.Repeat = domainexpense.RepeatMonthly
	movedDate.Date = time.Date(2026, time.December, 5, 0, 0, 0, 0, time.UTC)
	movedDate.UpdatedAt = f.now.Add(2 * time.Hour)
	_, err = f.repository.UpdateExpense(ctx, movedDate, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, movedDate, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, time.Date(2027, time.January, 5, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, schedule.ID))

	weekly := movedDate
	weekly.Repeat = domainexpense.RepeatWeekly
	weekly.UpdatedAt = f.now.Add(3 * time.Hour)
	updated, err := f.repository.UpdateExpense(ctx, weekly, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, weekly, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatWeekly, updated.Repeat)
	require.Equal(t, time.Date(2026, time.December, 12, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, schedule.ID))
}

func readNextDate(t *testing.T, pool *pgxpool.Pool, scheduleID pgtype.UUID) time.Time {
	t.Helper()

	var next time.Time
	require.NoError(t, pool.QueryRow(context.Background(),
		"SELECT next_date FROM recurring_schedules WHERE id = $1", scheduleID).Scan(&next))

	return next
}

func TestDeleteAndRestoreExpense(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	deleted, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: f.now.Add(time.Hour), UpdatedAt: f.now.Add(time.Hour),
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, deleted.Deleted())

	_, err = f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID})
	require.ErrorIs(t, err, domainexpense.ErrExpenseNotFound)

	hidden, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID, IncludeDeleted: true})
	require.NoError(t, err)
	require.Equal(t, created.ID, hidden.ID)

	restored, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: f.now.Add(2 * time.Hour),
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.False(t, restored.Deleted())

	page, err := f.repository.ListExpenses(ctx, domainexpense.ListQuery{ActorUserID: f.alex.ID, IncludeDeleted: true, Limit: 10})
	require.NoError(t, err)
	require.Len(t, page.Expenses, 1)
}

func TestItemClaimRecreatesFriendship(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	itemID := mustV7(t)
	input := domainexpense.Expense{
		ID: mustV7(t), Kind: domainexpense.KindExpense, GroupID: f.groupID, Description: "Dinner",
		Category: domaincategory.Dining, Currency: domainmoney.Currency("USD"), TotalMinor: 100,
		SplitMethod: domainsplit.MethodItemized, Date: f.now,
		Payers:    []domainexpense.Payer{{Person: f.alex, PaidMinor: 100}},
		Shares:    []domainexpense.Share{{Person: f.alex, OwedMinor: 100}},
		Items:     []domainexpense.Item{{ID: itemID, Name: "Wine", AmountMinor: 100}},
		CreatedBy: f.alex, UpdatedBy: f.alex, CreatedAt: f.now, UpdatedAt: f.now,
	}
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	_, err = f.queries.DeleteFriend(ctx, sqlc.DeleteFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)

	_, err = f.repository.SetItemClaim(ctx, domainexpense.ItemClaim{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, ItemID: itemID, PersonID: f.sam.ID, Claim: true, UpdatedAt: f.now.Add(time.Hour),
	}, f.createActivity(t, domainactivity.KindItemClaimed, created, f.sam, f.groupID, []uuid.UUID{f.alex.ID}))
	require.NoError(t, err)

	friends, err := f.queries.IsFriend(ctx, sqlc.IsFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)
	require.True(t, friends)
}

func TestGroupExpenseRecreatesFriendship(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	first := f.groupExpense(t, f.now, 8420, f.alex)
	_, err := f.repository.CreateExpense(ctx, first, nil, f.createActivity(t, domainactivity.KindExpenseCreated, first, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	_, err = f.queries.DeleteFriend(ctx, sqlc.DeleteFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)
	friends, err := f.queries.IsFriend(ctx, sqlc.IsFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)
	require.False(t, friends)

	second := f.groupExpense(t, f.now, 1000, f.sam)
	_, err = f.repository.CreateExpense(ctx, second, nil, f.createActivity(t, domainactivity.KindExpenseCreated, second, f.sam, f.groupID, []uuid.UUID{f.alex.ID}))
	require.NoError(t, err)

	friends, err = f.queries.IsFriend(ctx, sqlc.IsFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)
	require.True(t, friends)
}

func TestRestoringExpenseRecreatesFriendship(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	_, err = f.queries.DeleteFriend(ctx, sqlc.DeleteFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)

	_, err = f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: f.now.Add(time.Hour), UpdatedAt: f.now.Add(time.Hour),
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	_, err = f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: f.now.Add(2 * time.Hour),
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	friends, err := f.queries.IsFriend(ctx, sqlc.IsFriendParams{UserAID: pgtypeUUID(f.alex.ID), UserBID: pgtypeUUID(f.sam.ID)})
	require.NoError(t, err)
	require.True(t, friends)
}

func TestUpdateExpenseStartsAndStopsSchedule(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	weekly := created
	weekly.Repeat = domainexpense.RepeatWeekly
	weekly.UpdatedAt = f.now.Add(time.Hour)
	updated, err := f.repository.UpdateExpense(ctx, weekly, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, weekly, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatWeekly, updated.Repeat)
	require.NotEqual(t, uuid.Nil, updated.RecurringScheduleID)
	require.Equal(t, time.Date(2026, time.November, 27, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, pgtypeUUID(updated.RecurringScheduleID)))
	scheduleID := updated.RecurringScheduleID

	none := updated
	none.Repeat = domainexpense.RepeatNone
	none.UpdatedAt = f.now.Add(2 * time.Hour)
	updated, err = f.repository.UpdateExpense(ctx, none, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, none, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatNone, updated.Repeat)

	read, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID})
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatNone, read.Repeat)
	stopped := readStoppedAt(t, f.pool, pgtypeUUID(scheduleID))
	require.True(t, stopped.Valid)
	require.True(t, stopped.Time.Equal(f.now.Add(2*time.Hour)))
}

func TestDeleteAndRestoreRecurringExpenseResumesSchedule(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	schedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         domainexpense.RepeatMonthly,
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         f.now,
	}
	created, err := f.repository.CreateExpense(ctx, input, schedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, created.Repeat)

	deletedAt := time.Date(2026, time.November, 21, 10, 0, 0, 0, time.UTC)
	_, err = f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: deletedAt, UpdatedAt: deletedAt,
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	stopped := readStoppedAt(t, f.pool, pgtypeUUID(schedule.ID))
	require.True(t, stopped.Valid)
	require.True(t, stopped.Time.Equal(deletedAt))

	restoredAt := time.Date(2026, time.December, 25, 10, 0, 0, 0, time.UTC)
	restored, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: restoredAt,
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.False(t, restored.Deleted())
	require.Equal(t, domainexpense.RepeatMonthly, restored.Repeat)
	require.Equal(t, schedule.ID, restored.RecurringScheduleID)

	read, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID})
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, read.Repeat)
	require.False(t, readStoppedAt(t, f.pool, pgtypeUUID(schedule.ID)).Valid)
	nextDate := readNextDate(t, f.pool, pgtypeUUID(schedule.ID))
	require.True(t, nextDate.After(time.Date(2026, time.December, 25, 0, 0, 0, 0, time.UTC)), "next_date %s must be after the restore date", nextDate)
	require.Equal(t, time.Date(2027, time.January, 20, 0, 0, 0, 0, time.UTC), nextDate)
}

func (f *fixture) createMonthlyRecurring(t *testing.T) (domainexpense.Expense, uuid.UUID) {
	t.Helper()

	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	schedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         domainexpense.RepeatMonthly,
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         f.now,
	}
	created, err := f.repository.CreateExpense(ctx, input, schedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	return created, schedule.ID
}

func TestSecondDeleteFailsAndRestoreStillResumesSchedule(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	created, scheduleID := f.createMonthlyRecurring(t)

	deletedAt := time.Date(2026, time.November, 21, 10, 0, 0, 0, time.UTC)
	_, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: deletedAt, UpdatedAt: deletedAt,
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	secondDeleteAt := deletedAt.Add(time.Hour)
	_, err = f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: secondDeleteAt, UpdatedAt: secondDeleteAt,
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.ErrorIs(t, err, domainexpense.ErrExpenseDeleted)

	hidden, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID, IncludeDeleted: true})
	require.NoError(t, err)
	require.True(t, hidden.DeletedAt.Equal(deletedAt))

	deletedActivities := 0
	for _, activity := range readActivities(t, f.pool, created.ID) {
		if activity.Kind == string(domainactivity.KindExpenseDeleted) {
			deletedActivities++
		}
	}
	require.Equal(t, 1, deletedActivities)

	edited := hidden
	edited.UpdatedAt = secondDeleteAt
	_, err = f.repository.UpdateExpense(ctx, edited, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, edited, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.ErrorIs(t, err, domainexpense.ErrExpenseDeleted)

	restoredAt := time.Date(2026, time.December, 25, 10, 0, 0, 0, time.UTC)
	restored, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: restoredAt,
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, restored.Repeat)
	require.Equal(t, scheduleID, restored.RecurringScheduleID)
	require.Equal(t, time.Date(2027, time.January, 20, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, pgtypeUUID(scheduleID)))

	restoredAgain, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: restoredAt.Add(time.Hour),
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.False(t, restoredAgain.Deleted())
	restoredActivities := 0
	for _, activity := range readActivities(t, f.pool, created.ID) {
		if activity.Kind == string(domainactivity.KindExpenseRestored) {
			restoredActivities++
		}
	}
	require.Equal(t, 1, restoredActivities)
}

func TestUpdateGeneratedInstanceKeepsParentScheduleProvenance(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	parent, scheduleID := f.createMonthlyRecurring(t)

	instance, err := f.repository.CreateInstanceTx(ctx, f.queries, domainexpense.Instance{
		ID:                  mustV7(t),
		TemplateExpenseID:   parent.ID,
		RecurringScheduleID: scheduleID,
		ActorUserID:         f.alex.ID,
		Date:                time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedAt:           f.now.Add(24 * time.Hour),
	})
	require.NoError(t, err)
	require.Equal(t, scheduleID, instance.RecurringScheduleID)

	madeRecurring := instance
	madeRecurring.Repeat = domainexpense.RepeatWeekly
	madeRecurring.UpdatedAt = f.now.Add(2 * time.Hour)
	updated, err := f.repository.UpdateExpense(ctx, madeRecurring, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, madeRecurring, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatWeekly, updated.Repeat)

	ownSchedule, err := f.queries.GetActiveRecurringScheduleByTemplate(ctx, pgtypeUUID(instance.ID))
	require.NoError(t, err)
	require.Equal(t, string(domainexpense.RepeatWeekly), ownSchedule.Frequency)
	require.Equal(t, ownSchedule.ID, pgtypeUUID(updated.RecurringScheduleID))
	require.NotEqual(t, scheduleID, updated.RecurringScheduleID)

	read, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: instance.ID})
	require.NoError(t, err)
	require.Equal(t, ownSchedule.ID, pgtypeUUID(read.RecurringScheduleID))

	var linked uuid.UUID
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT recurring_schedule_id FROM expenses WHERE id = $1", instance.ID).Scan(&linked))
	require.Equal(t, scheduleID, linked)

	movedParent := parent
	movedParent.Date = time.Date(2026, time.December, 5, 0, 0, 0, 0, time.UTC)
	movedParent.Repeat = domainexpense.RepeatMonthly
	movedParent.UpdatedAt = f.now.Add(3 * time.Hour)
	_, err = f.repository.UpdateExpense(ctx, movedParent, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, movedParent, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, time.Date(2027, time.February, 5, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, pgtypeUUID(scheduleID)))
}

func TestReenabledTemplateScheduleSkipsCopiedPeriodsAndMissedPeriods(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	templateDate := time.Date(2026, time.January, 1, 0, 0, 0, 0, time.UTC)
	input := f.groupExpense(t, templateDate, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	oldSchedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         domainexpense.RepeatMonthly,
		NextDate:          time.Date(2026, time.February, 1, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         templateDate,
	}
	created, err := f.repository.CreateExpense(ctx, input, oldSchedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	for _, copyDate := range []time.Time{
		time.Date(2026, time.February, 1, 0, 0, 0, 0, time.UTC),
		time.Date(2026, time.March, 1, 0, 0, 0, 0, time.UTC),
	} {
		_, err := f.repository.CreateInstanceTx(ctx, f.queries, domainexpense.Instance{
			ID:                  mustV7(t),
			TemplateExpenseID:   created.ID,
			RecurringScheduleID: oldSchedule.ID,
			ActorUserID:         f.alex.ID,
			Date:                copyDate,
			CreatedAt:           copyDate,
		})
		require.NoError(t, err)
	}

	stopped := created
	stopped.Repeat = domainexpense.RepeatNone
	stopped.UpdatedAt = time.Date(2026, time.March, 5, 10, 0, 0, 0, time.UTC)
	_, err = f.repository.UpdateExpense(ctx, stopped, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, stopped, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.True(t, readStoppedAt(t, f.pool, pgtypeUUID(oldSchedule.ID)).Valid)

	reenabled := created
	reenabled.Repeat = domainexpense.RepeatMonthly
	reenabled.UpdatedAt = time.Date(2026, time.February, 15, 10, 0, 0, 0, time.UTC)
	updated, err := f.repository.UpdateExpense(ctx, reenabled, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, reenabled, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, updated.Repeat)
	require.NotEqual(t, uuid.Nil, updated.RecurringScheduleID)
	require.NotEqual(t, oldSchedule.ID, updated.RecurringScheduleID)

	nextDate := readNextDate(t, f.pool, pgtypeUUID(updated.RecurringScheduleID))
	require.False(t, nextDate.Before(time.Date(2026, time.February, 15, 0, 0, 0, 0, time.UTC)), "next_date %s must be on or after the update day", nextDate)
	require.Equal(t, time.Date(2026, time.April, 1, 0, 0, 0, 0, time.UTC), nextDate)

	var linked uuid.UUID
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT recurring_schedule_id FROM expenses WHERE id = $1", created.ID).Scan(&linked))
	require.Equal(t, oldSchedule.ID, linked)

	weekly := updated
	weekly.Repeat = domainexpense.RepeatWeekly
	weekly.UpdatedAt = time.Date(2026, time.February, 15, 12, 0, 0, 0, time.UTC)
	changed, err := f.repository.UpdateExpense(ctx, weekly, nil, f.createActivity(t, domainactivity.KindExpenseUpdated, weekly, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatWeekly, changed.Repeat)
	require.Equal(t, updated.RecurringScheduleID, changed.RecurringScheduleID)
	require.Equal(t, time.Date(2026, time.March, 12, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, pgtypeUUID(updated.RecurringScheduleID)))
}

func TestRestoreOnDueDayKeepsDueOccurrence(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	created, scheduleID := f.createMonthlyRecurring(t)

	deletedAt := time.Date(2026, time.December, 20, 9, 0, 0, 0, time.UTC)
	_, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: deletedAt, UpdatedAt: deletedAt,
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	restored, err := f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: deletedAt.Add(time.Hour),
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatMonthly, restored.Repeat)
	require.Equal(t, scheduleID, restored.RecurringScheduleID)
	require.False(t, readStoppedAt(t, f.pool, pgtypeUUID(scheduleID)).Valid)
	require.Equal(t, time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC), readNextDate(t, f.pool, pgtypeUUID(scheduleID)))
}

func TestRestoreRecurringExpenseKeepsUserStoppedScheduleStopped(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	input.Repeat = domainexpense.RepeatMonthly
	schedule := &domainexpense.ScheduleInput{
		ID:                mustV7(t),
		TemplateExpenseID: input.ID,
		Frequency:         domainexpense.RepeatMonthly,
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   f.alex.ID,
		CreatedAt:         f.now,
	}
	created, err := f.repository.CreateExpense(ctx, input, schedule, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	userStoppedAt := time.Date(2026, time.November, 22, 9, 0, 0, 0, time.UTC)
	_, err = f.queries.StopRecurringSchedule(ctx, sqlc.StopRecurringScheduleParams{
		ID: pgtypeUUID(schedule.ID), StoppedAt: pgtypeTimestamptz(userStoppedAt),
	})
	require.NoError(t, err)

	deletedAt := time.Date(2026, time.November, 23, 10, 0, 0, 0, time.UTC)
	_, err = f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: true, DeletedAt: deletedAt, UpdatedAt: deletedAt,
	}, f.createActivity(t, domainactivity.KindExpenseDeleted, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)
	stopped := readStoppedAt(t, f.pool, pgtypeUUID(schedule.ID))
	require.True(t, stopped.Valid)
	require.True(t, stopped.Time.Equal(userStoppedAt))

	restoredAt := time.Date(2026, time.December, 25, 10, 0, 0, 0, time.UTC)
	_, err = f.repository.SetExpenseDeleted(ctx, domainexpense.Deletion{
		ActorUserID: f.alex.ID, ExpenseID: created.ID, Deleted: false, UpdatedAt: restoredAt,
	}, f.createActivity(t, domainactivity.KindExpenseRestored, created, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	read, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID})
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatNone, read.Repeat)
	stopped = readStoppedAt(t, f.pool, pgtypeUUID(schedule.ID))
	require.True(t, stopped.Valid)
	require.True(t, stopped.Time.Equal(userStoppedAt))
}

func readStoppedAt(t *testing.T, pool *pgxpool.Pool, scheduleID pgtype.UUID) pgtype.Timestamptz {
	t.Helper()

	var stoppedAt pgtype.Timestamptz
	require.NoError(t, pool.QueryRow(context.Background(),
		"SELECT stopped_at FROM recurring_schedules WHERE id = $1", scheduleID).Scan(&stoppedAt))

	return stoppedAt
}

func TestComments(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	commentID := mustV7(t)
	comment, err := f.repository.CreateComment(ctx, domainexpense.NewComment{
		ID: commentID, ExpenseID: created.ID, AuthorID: f.sam.ID, Body: "I paid the tip", CreatedAt: f.now,
	}, f.createActivity(t, domainactivity.KindCommentAdded, created, f.sam, f.groupID, []uuid.UUID{f.alex.ID}))
	require.NoError(t, err)
	require.Equal(t, "Sam Chen", comment.Author.Name)
	require.Equal(t, "I paid the tip", comment.Body)

	comments, err := f.repository.ListComments(ctx, f.alex.ID, created.ID)
	require.NoError(t, err)
	require.Equal(t, []domainexpense.Comment{comment}, comments)

	withCount, err := f.repository.GetExpense(ctx, domainexpense.GetInput{ActorUserID: f.alex.ID, ExpenseID: created.ID})
	require.NoError(t, err)
	require.Equal(t, 1, withCount.CommentCount)

	require.NoError(t, f.repository.DeleteComment(ctx, domainexpense.CommentDeletion{
		ActorUserID: f.sam.ID, ExpenseID: created.ID, CommentID: commentID, DeletedAt: f.now.Add(time.Hour),
	}))
	comments, err = f.repository.ListComments(ctx, f.alex.ID, created.ID)
	require.NoError(t, err)
	require.Empty(t, comments)
	_, err = f.repository.GetComment(ctx, created.ID, commentID)
	require.ErrorIs(t, err, domainexpense.ErrCommentNotFound)
}

func TestDeleteCommentClearsActivityBodyAndSkipsPendingPush(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	commentID := mustV7(t)
	record := f.createActivity(t, domainactivity.KindCommentAdded, created, f.sam, f.groupID, []uuid.UUID{f.alex.ID})
	record.Payload.CommentBody = "secret tip"
	record.Payload.CommentID = &commentID
	_, err = f.repository.CreateComment(ctx, domainexpense.NewComment{
		ID: commentID, ExpenseID: created.ID, AuthorID: f.sam.ID, Body: "secret tip", CreatedAt: f.now,
	}, record)
	require.NoError(t, err)

	require.NoError(t, f.repository.DeleteComment(ctx, domainexpense.CommentDeletion{
		ActorUserID: f.sam.ID, ExpenseID: created.ID, CommentID: commentID, DeletedAt: f.now.Add(time.Hour),
	}))

	var body *string
	require.NoError(t, f.pool.QueryRow(ctx, "SELECT payload->>'comment_body' FROM activities WHERE id = $1", record.ID).Scan(&body))
	require.Nil(t, body)

	var pushState string
	require.NoError(t, f.pool.QueryRow(ctx,
		"SELECT push_state FROM activity_recipients WHERE activity_id = $1 AND user_id = $2", record.ID, f.alex.ID).Scan(&pushState))
	require.Equal(t, "skipped", pushState)
}

func TestCreateInstanceTx(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	template := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, template, nil, f.createActivity(t, domainactivity.KindExpenseCreated, template, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	scheduleID := mustV7(t)
	_, err = f.queries.CreateRecurringSchedule(ctx, sqlc.CreateRecurringScheduleParams{
		ID:                pgtypeUUID(scheduleID),
		TemplateExpenseID: pgtypeUUID(created.ID),
		Frequency:         "monthly",
		NextDate:          time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC),
		CreatedByUserID:   pgtypeUUID(f.alex.ID),
		CreatedAt:         pgtypeTimestamptz(f.now),
	})
	require.NoError(t, err)

	dueDate := time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC)
	instance, err := f.repository.CreateInstanceTx(ctx, f.queries, domainexpense.Instance{
		ID:                  mustV7(t),
		TemplateExpenseID:   created.ID,
		RecurringScheduleID: scheduleID,
		ActorUserID:         f.alex.ID,
		Date:                dueDate,
		CreatedAt:           f.now.Add(24 * time.Hour),
	})
	require.NoError(t, err)
	require.NotEqual(t, created.ID, instance.ID)
	require.Equal(t, dueDate, instance.Date)
	require.Equal(t, scheduleID, instance.RecurringScheduleID)
	require.Equal(t, domainexpense.RepeatNone, instance.Repeat)
	require.False(t, instance.HasReceipt())
	require.Equal(t, viewPayers(created.Payers), viewPayers(instance.Payers))
	require.Equal(t, viewShares(created.Shares), viewShares(instance.Shares))
	require.Equal(t, "Alex Rivera", instance.CreatedBy.Name)
}

func TestListExpensesForActorByIDs(t *testing.T) {
	t.Parallel()

	f := newFixture(t)
	ctx := context.Background()
	input := f.groupExpense(t, f.now, 8420, f.alex)
	created, err := f.repository.CreateExpense(ctx, input, nil, f.createActivity(t, domainactivity.KindExpenseCreated, input, f.alex, f.groupID, []uuid.UUID{f.sam.ID}))
	require.NoError(t, err)

	expenses, err := f.repository.ListExpensesForActorByIDs(ctx, f.sam.ID, []uuid.UUID{created.ID})
	require.NoError(t, err)
	require.Len(t, expenses, 1)
	require.Equal(t, created.ID, expenses[0].ID)
	require.Len(t, expenses[0].Shares, 2)

	hidden, err := f.repository.ListExpensesForActorByIDs(ctx, f.grandma.ID, []uuid.UUID{created.ID})
	require.NoError(t, err)
	require.Empty(t, hidden)
}

type activityRow struct {
	Kind          string
	ChangedFields []string
	ViaAgent      bool
}

func readActivities(t *testing.T, pool *pgxpool.Pool, expenseID uuid.UUID) []activityRow {
	t.Helper()

	rows, err := pool.Query(context.Background(),
		"SELECT kind, payload, via_agent FROM activities WHERE expense_id = $1 ORDER BY created_at, id", expenseID)
	require.NoError(t, err)
	defer rows.Close()

	var activities []activityRow
	for rows.Next() {
		var kind string
		var payload []byte
		var viaAgent bool
		require.NoError(t, rows.Scan(&kind, &payload, &viaAgent))
		var decoded struct {
			ChangedFields []string `json:"changed_fields"`
		}
		require.NoError(t, json.Unmarshal(payload, &decoded))
		activities = append(activities, activityRow{Kind: kind, ChangedFields: decoded.ChangedFields, ViaAgent: viaAgent})
	}
	require.NoError(t, rows.Err())

	return activities
}

func mustV7(t *testing.T) uuid.UUID {
	t.Helper()

	id, err := uuid.NewV7()
	require.NoError(t, err)

	return id
}

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	return pgtype.UUID{Bytes: value, Valid: true}
}

func pgtypeText(value string) pgtype.Text {
	if value == "" {
		return pgtype.Text{}
	}

	return pgtype.Text{String: value, Valid: true}
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

type shareView struct {
	PersonID  uuid.UUID
	OwedMinor int64
	Value     string
}

func viewShares(shares []domainexpense.Share) []shareView {
	out := make([]shareView, 0, len(shares))
	for _, share := range shares {
		out = append(out, shareView{PersonID: share.Person.ID, OwedMinor: share.OwedMinor, Value: share.Value})
	}

	return out
}

type payerView struct {
	PersonID  uuid.UUID
	PaidMinor int64
}

func viewPayers(payers []domainexpense.Payer) []payerView {
	out := make([]payerView, 0, len(payers))
	for _, payer := range payers {
		out = append(out, payerView{PersonID: payer.Person.ID, PaidMinor: payer.PaidMinor})
	}

	return out
}
