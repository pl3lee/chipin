//go:build integration
// +build integration

package csvexchange_test

import (
	"bytes"
	"context"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"slices"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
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
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	csvexchangeservice "github.com/pl3lee/chipin/api/internal/service/csvexchange"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	testpostgres "github.com/pl3lee/chipin/api/internal/testutil/postgres"
	"github.com/stretchr/testify/require"
)

type roundTrip struct {
	pool              *pgxpool.Pool
	ctx               context.Context
	dev               domainuser.User
	groupService      *groupservice.GroupServiceImpl
	expenseService    *expenseservice.ExpenseServiceImpl
	expenseRepository *expenserepo.ExpenseRepositoryImpl
	peopleRepository  *peoplerepo.PeopleRepositoryImpl
	conversionService *conversionservice.ConversionServiceImpl
	balanceService    *balanceservice.BalanceServiceImpl
	exchange          *csvexchangeservice.ExchangeServiceImpl
	people            map[string]uuid.UUID
}

type conversionGateway struct{}

func (conversionGateway) GetRates(_ context.Context, base money.Currency) (fx.Rates, error) {
	if base != "EUR" {
		return fx.Rates{}, fx.ErrRateNotFound
	}

	return fx.Rates{Base: "EUR", Date: "2026-09-01", Quotes: map[money.Currency]string{"CAD": "1.5"}}, nil
}

func newRoundTrip(t *testing.T) *roundTrip {
	t.Helper()

	pool := testpostgres.NewPool(t)
	queries := sqlc.New(pool)
	transactor := repositorydb.NewPgxTransactor(pool)
	activities := activityrepo.NewActivityRepository(queries, transactor)
	signIns := identityrepo.NewSignInRepository(queries, transactor)
	dev, err := authservice.EnsureLocalBypassUser(context.Background(), signIns)
	require.NoError(t, err)

	peopleRepository := peoplerepo.NewPeopleRepository(queries, transactor)
	ledgerEntries := ledgerentriesrepo.NewLedgerEntryRepository(queries)
	balanceService := balanceservice.NewBalanceService(ledgerEntries, nil)
	groupRepository := grouprepo.NewGroupRepository(queries, transactor, activities)
	groupService := groupservice.NewGroupService(groupRepository, peopleRepository, balanceService, domainanalytics.Noop{}, blockrepo.NewBlockRepository(sqlc.New(pool)))
	expenseRepository := expenserepo.NewExpenseRepository(queries, transactor, activities, peopleRepository, groupRepository)
	expenseService := expenseservice.NewExpenseService(expenseRepository, receiptstore.NewReceiptStore(t.TempDir()), nil, domainanalytics.Noop{}, blockrepo.NewBlockRepository(sqlc.New(pool)))
	conversionRepository := conversionrepo.NewConversionRepository(queries, transactor, activities, ledgerEntries)
	conversionService := conversionservice.NewConversionService(ledgerEntries, conversionRepository, conversionGateway{})

	return &roundTrip{
		pool:              pool,
		ctx:               context.Background(),
		dev:               dev,
		groupService:      groupService,
		expenseService:    expenseService,
		expenseRepository: expenseRepository,
		peopleRepository:  peopleRepository,
		conversionService: conversionService,
		balanceService:    balanceService,
		exchange:          csvexchangeservice.NewExchangeService(expenseRepository, groupService),
		people:            map[string]uuid.UUID{dev.Name: dev.ID},
	}
}

func slicesSortUUIDs(ids []uuid.UUID) {
	slices.SortFunc(ids, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})
}

func pgUUID(id uuid.UUID) pgtype.UUID {
	return pgtype.UUID{Bytes: id, Valid: true}
}

// The import locks the group row, then share-locks the membership rows. Account
// deletion locks the person row, then the group rows. Holding both first locks
// at once must block, not deadlock: the import never locks the user row.
func TestImportLocksDoNotDeadlockWithAccountDeletion(t *testing.T) {
	t.Parallel()

	trip := newRoundTrip(t)
	group, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User: trip.dev, Name: "Lock order", Kind: "trip", DefaultCurrency: "EUR",
		Members: []groupservice.MemberSpec{{Name: "Sam Rivera"}},
	})
	require.NoError(t, err)
	samID := trip.people["Sam Rivera"]
	if samID == uuid.Nil {
		for _, member := range group.Group.Members {
			if member.User.Name == "Sam Rivera" {
				samID = member.User.ID
			}
		}
	}
	require.NotEqual(t, uuid.Nil, samID)

	ctx, cancel := context.WithTimeout(trip.ctx, 30*time.Second)
	defer cancel()
	queries := sqlc.New(trip.pool)
	groupLocked := make(chan struct{})
	importPeople := make(chan struct{})
	var importPeopleOnce sync.Once
	releaseImport := func() { importPeopleOnce.Do(func() { close(importPeople) }) }
	defer releaseImport()
	imported := make(chan error, 1)
	go func() {
		importTx, beginErr := trip.pool.Begin(ctx)
		if beginErr != nil {
			imported <- beginErr
			return
		}
		defer func() { _ = importTx.Rollback(ctx) }()
		importQueries := queries.WithTx(importTx)
		if _, lockErr := importQueries.LockGroup(ctx, pgUUID(group.Group.ID)); lockErr != nil {
			imported <- lockErr
			return
		}
		close(groupLocked)
		<-importPeople
		if _, lockErr := importQueries.LockGroupImportPeople(ctx, sqlc.LockGroupImportPeopleParams{
			GroupID:   pgUUID(group.Group.ID),
			PersonIds: []pgtype.UUID{pgUUID(trip.dev.ID), pgUUID(samID)},
		}); lockErr != nil {
			imported <- lockErr
			return
		}
		imported <- importTx.Commit(ctx)
	}()

	waitLocked := func(locked <-chan struct{}, other <-chan error, what string) {
		select {
		case <-locked:
		case err := <-other:
			t.Fatalf("%s failed before taking its first lock: %v", what, err)
		case <-time.After(10 * time.Second):
			t.Fatalf("%s did not take its first lock", what)
		}
	}
	waitLocked(groupLocked, imported, "import")

	deletionLocked := make(chan struct{})
	deletePID := make(chan int32, 1)
	deleted := make(chan error, 1)
	go func() {
		deleteTx, beginErr := trip.pool.Begin(ctx)
		if beginErr != nil {
			deleted <- beginErr
			return
		}
		defer func() { _ = deleteTx.Rollback(ctx) }()
		var pid int32
		if pidErr := deleteTx.QueryRow(ctx, "SELECT pg_backend_pid()").Scan(&pid); pidErr != nil {
			deleted <- pidErr
			return
		}
		deletePID <- pid
		deleteQueries := queries.WithTx(deleteTx)
		if _, lockErr := deleteQueries.LockAccount(ctx, pgUUID(trip.dev.ID)); lockErr != nil {
			deleted <- lockErr
			return
		}
		close(deletionLocked)
		_, lockErr := deleteQueries.LockMemberGroups(ctx, pgUUID(trip.dev.ID))
		deleted <- lockErr
	}()

	waitLocked(deletionLocked, deleted, "deletion")
	pid := <-deletePID

	blocked := false
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) && !blocked {
		select {
		case err := <-deleted:
			t.Fatalf("deletion finished before the import took its second lock: %v", err)
		case err := <-imported:
			t.Fatalf("import finished before the deletion blocked: %v", err)
		default:
		}
		var waiting int
		require.NoError(t, trip.pool.QueryRow(ctx,
			"SELECT count(*) FROM pg_locks WHERE pid = $1 AND NOT granted", pid).Scan(&waiting))
		blocked = waiting > 0
		if !blocked {
			time.Sleep(25 * time.Millisecond)
		}
	}
	require.True(t, blocked, "deletion is not waiting on the group lock")

	releaseImport()
	select {
	case err := <-imported:
		require.NoError(t, err)
	case <-time.After(10 * time.Second):
		t.Fatal("import did not finish after the deletion blocked")
	}
	select {
	case err := <-deleted:
		require.NoError(t, err)
	case <-time.After(10 * time.Second):
		t.Fatal("deletion did not finish after the import committed")
	}
}

func TestImportRejectsAnInvalidFinalRowWithoutAddingPlaceholders(t *testing.T) {
	t.Parallel()
	trip := newRoundTrip(t)
	group, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User: trip.dev, Name: "Invalid import", Kind: "trip", DefaultCurrency: "EUR",
	})
	require.NoError(t, err)

	_, err = trip.exchange.Import(trip.ctx, csvexchangeservice.ImportInput{
		Actor:   trip.dev,
		GroupID: group.Group.ID,
		File: strings.NewReader("Date,Description,Category,Cost,Currency,You,Jamie\n" +
			"2026-09-01,Valid row,Dining out,10.00,EUR,5.00,-5.00\n" +
			"2026-09-02,Invalid row,Dining out,10.00,EUR,5.00,-6.00\n"),
		Mapping: []csvexchangeservice.ColumnMapping{
			{Column: "You", PersonID: trip.dev.ID},
			{Column: "Jamie", CreatePlaceholderName: "Jamie"},
		},
	})
	require.ErrorIs(t, err, csvexchangeservice.ErrInvalidRow)
	current, err := trip.groupService.GetGroup(trip.ctx, groupservice.GetGroupInput{
		UserID: trip.dev.ID, GroupID: group.Group.ID,
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff([]uuid.UUID{trip.dev.ID}, current.Group.MemberIDs()))
	expenses, err := trip.expenseService.ListExpenses(trip.ctx, expenseservice.ListExpensesInput{
		Actor: trip.dev, Query: domainexpense.ListQuery{GroupID: group.Group.ID},
	})
	require.NoError(t, err)
	require.Empty(t, expenses.Expenses)
}

func TestImportRollsBackPeopleAndExpensesAfterAWriteFails(t *testing.T) {
	t.Parallel()
	trip := newRoundTrip(t)
	group, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User: trip.dev, Name: "Failed import commit", Kind: "trip", DefaultCurrency: "EUR",
	})
	require.NoError(t, err)
	existing, err := trip.expenseService.CreateExpense(trip.ctx, expenseservice.CreateExpenseInput{
		Actor: trip.dev,
		Expense: domainexpense.Input{
			Kind: domainexpense.KindExpense, GroupID: group.Group.ID, Description: "Original",
			Category: category.Dining, Currency: "EUR", TotalMinor: 1000,
			Date:   time.Date(2026, time.September, 1, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{{Person: trip.dev, PaidMinor: 1000}},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				{PersonID: trip.dev.ID},
			}},
		},
	})
	require.NoError(t, err)
	// The duplicate ID fails after the placeholder and the first expense were written.
	first := existing
	first.ID = uuid.Must(uuid.NewV7())
	placeholderID := uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	err = trip.expenseRepository.ImportExpenses(trip.ctx, []domainexpense.Expense{first, existing}, domainactivity.NewActivity{
		ID: uuid.Must(uuid.NewV7()), ActorUserID: trip.dev.ID, GroupID: group.Group.ID,
		Kind: domainactivity.KindExpenseCreated, CreatedAt: now,
	}, domainexpense.ImportPeople{
		ExistingIDs: []uuid.UUID{trip.dev.ID},
		Placeholders: []domainuser.User{{
			ID: placeholderID, Name: "Jamie", CreatedByUserID: trip.dev.ID,
			DefaultCurrency: domainuser.DefaultCurrency, CreatedAt: now, UpdatedAt: now,
		}},
	})
	var dbError *pgconn.PgError
	require.ErrorAs(t, err, &dbError)
	require.Equal(t, "23505", dbError.Code)
	_, err = trip.peopleRepository.GetPerson(trip.ctx, placeholderID)
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
	_, err = trip.expenseRepository.GetExpense(trip.ctx, domainexpense.GetInput{
		ActorUserID: trip.dev.ID, ExpenseID: first.ID,
	})
	require.ErrorIs(t, err, domainexpense.ErrExpenseNotFound)
}

func TestImportActivityRecipientsComeFromTheTransactionRoster(t *testing.T) {
	t.Parallel()

	trip := newRoundTrip(t)
	group, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User: trip.dev, Name: "Recipient roster", Kind: "trip", DefaultCurrency: "EUR",
		Members: []groupservice.MemberSpec{{Name: "Sam Rivera"}},
	})
	require.NoError(t, err)
	var samID uuid.UUID
	for _, member := range group.Group.Members {
		if member.User.Name == "Sam Rivera" {
			samID = member.User.ID
		}
	}
	require.NotEqual(t, uuid.Nil, samID)

	existing, err := trip.expenseService.CreateExpense(trip.ctx, expenseservice.CreateExpenseInput{
		Actor: trip.dev,
		Expense: domainexpense.Input{
			Kind: domainexpense.KindExpense, GroupID: group.Group.ID, Description: "Original",
			Category: category.Dining, Currency: "EUR", TotalMinor: 1000,
			Date:   time.Date(2026, time.September, 1, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{{Person: trip.dev, PaidMinor: 1000}},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				{PersonID: trip.dev.ID},
			}},
		},
	})
	require.NoError(t, err)
	first := existing
	first.ID = uuid.Must(uuid.NewV7())
	placeholderID := uuid.Must(uuid.NewV7())
	activityID := uuid.Must(uuid.NewV7())
	now := time.Now().UTC()
	err = trip.expenseRepository.ImportExpenses(trip.ctx, []domainexpense.Expense{first}, domainactivity.NewActivity{
		ID: activityID, ActorUserID: trip.dev.ID, GroupID: group.Group.ID,
		Kind: domainactivity.KindExpenseCreated, CreatedAt: now,
		Recipients: []uuid.UUID{trip.dev.ID},
	}, domainexpense.ImportPeople{
		ExistingIDs: []uuid.UUID{trip.dev.ID},
		Placeholders: []domainuser.User{{
			ID: placeholderID, Name: "Jamie", CreatedByUserID: trip.dev.ID,
			DefaultCurrency: domainuser.DefaultCurrency, CreatedAt: now, UpdatedAt: now,
		}},
	})
	require.NoError(t, err)

	rows, err := trip.pool.Query(trip.ctx,
		"SELECT user_id FROM activity_recipients WHERE activity_id = $1 ORDER BY user_id", activityID)
	require.NoError(t, err)
	defer rows.Close()
	recipients := []uuid.UUID{}
	for rows.Next() {
		var recipient uuid.UUID
		require.NoError(t, rows.Scan(&recipient))
		recipients = append(recipients, recipient)
	}
	require.NoError(t, rows.Err())
	want := []uuid.UUID{trip.dev.ID, samID, placeholderID}
	slicesSortUUIDs(want)
	require.Equal(t, want, recipients)
}

func TestImportRoundTripKeepsGroupNets(t *testing.T) {
	t.Parallel()

	trip := newRoundTrip(t)
	source, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User:            trip.dev,
		Name:            "Lisbon trip",
		Kind:            "trip",
		DefaultCurrency: "EUR",
		Members:         []groupservice.MemberSpec{{Name: "Sam Rivera"}, {Name: "Alex Chen"}},
	})
	require.NoError(t, err)
	for _, member := range source.Group.Members {
		trip.people[member.User.Name] = member.User.ID
	}

	trip.createFixtures(t, source.Group.ID)

	exported, err := trip.exchange.Export(trip.ctx, csvexchangeservice.ExportInput{Actor: trip.dev, GroupID: source.Group.ID})
	require.NoError(t, err)
	require.Equal(t, "chipin-lisbon-trip-"+time.Now().UTC().Format("2006-01-02")+".csv", exported.Filename)

	preview, err := trip.exchange.PreviewImport(trip.ctx, csvexchangeservice.PreviewImportInput{
		Actor:   trip.dev,
		GroupID: source.Group.ID,
		File:    bytes.NewReader(exported.Content),
	})
	require.NoError(t, err)
	require.Equal(t, 9, preview.RowCount)

	target, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User:            trip.dev,
		Name:            "Lisbon trip copy",
		Kind:            "trip",
		DefaultCurrency: "EUR",
	})
	require.NoError(t, err)

	mapping := make([]csvexchangeservice.ColumnMapping, 0, len(preview.PeopleColumns))
	for _, column := range preview.PeopleColumns {
		if column == trip.dev.Name {
			mapping = append(mapping, csvexchangeservice.ColumnMapping{Column: column, PersonID: trip.dev.ID})
			continue
		}
		mapping = append(mapping, csvexchangeservice.ColumnMapping{Column: column, CreatePlaceholderName: column})
	}
	imported, err := trip.exchange.Import(trip.ctx, csvexchangeservice.ImportInput{
		Actor:    trip.dev,
		GroupID:  target.Group.ID,
		File:     bytes.NewReader(exported.Content),
		FileName: exported.Filename,
		Mapping:  mapping,
	})
	require.NoError(t, err)
	require.Equal(t, preview.RowCount, imported.ImportedCount)

	require.Empty(t, cmp.Diff(trip.groupNets(t, source.Group.ID), trip.groupNets(t, target.Group.ID)))
}

// TestImportRoundTripsAThreePersonConversion exports a group after a
// three-person conversion and imports it back: a conversion leg spans several
// payers and receivers, so the export has to write it as rows a payment can
// carry, and the balances have to come out the same.
func TestImportRoundTripsAThreePersonConversion(t *testing.T) {
	t.Parallel()

	trip := newRoundTrip(t)
	source, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User:            trip.dev,
		Name:            "Lisbon trip",
		Kind:            "trip",
		DefaultCurrency: "EUR",
		Members:         []groupservice.MemberSpec{{Name: "Sam Rivera"}, {Name: "Alex Chen"}},
	})
	require.NoError(t, err)
	for _, member := range source.Group.Members {
		trip.people[member.User.Name] = member.User.ID
	}

	_, err = trip.expenseService.CreateExpense(trip.ctx, expenseservice.CreateExpenseInput{
		Actor: trip.dev,
		Expense: domainexpense.Input{
			Kind: domainexpense.KindExpense, GroupID: source.Group.ID, Description: "Airbnb in Alfama",
			Category: category.Lodging, Currency: money.Currency("EUR"), TotalMinor: 9000,
			Date:   time.Date(2026, time.September, 2, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{{Person: trip.dev, PaidMinor: 9000}},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				{PersonID: trip.people[trip.dev.Name]}, {PersonID: trip.people["Sam Rivera"]}, {PersonID: trip.people["Alex Chen"]},
			}},
		},
	})
	require.NoError(t, err)
	converted, err := trip.conversionService.Create(trip.ctx, conversionservice.Input{
		Actor: trip.dev, GroupID: source.Group.ID, Currency: "CAD",
	})
	require.NoError(t, err)
	require.Len(t, converted.Legs, 3)

	exported, err := trip.exchange.Export(trip.ctx, csvexchangeservice.ExportInput{Actor: trip.dev, GroupID: source.Group.ID})
	require.NoError(t, err)
	preview, err := trip.exchange.PreviewImport(trip.ctx, csvexchangeservice.PreviewImportInput{
		Actor:   trip.dev,
		GroupID: source.Group.ID,
		File:    bytes.NewReader(exported.Content),
	})
	require.NoError(t, err)

	target, err := trip.groupService.CreateGroup(trip.ctx, groupservice.CreateGroupInput{
		User:            trip.dev,
		Name:            "Lisbon trip copy",
		Kind:            "trip",
		DefaultCurrency: "EUR",
	})
	require.NoError(t, err)

	mapping := make([]csvexchangeservice.ColumnMapping, 0, len(preview.PeopleColumns))
	for _, column := range preview.PeopleColumns {
		if column == trip.dev.Name {
			mapping = append(mapping, csvexchangeservice.ColumnMapping{Column: column, PersonID: trip.dev.ID})
			continue
		}
		mapping = append(mapping, csvexchangeservice.ColumnMapping{Column: column, CreatePlaceholderName: column})
	}
	imported, err := trip.exchange.Import(trip.ctx, csvexchangeservice.ImportInput{
		Actor:    trip.dev,
		GroupID:  target.Group.ID,
		File:     bytes.NewReader(exported.Content),
		FileName: exported.Filename,
		Mapping:  mapping,
	})
	require.NoError(t, err)
	require.Equal(t, preview.RowCount, imported.ImportedCount)

	require.Empty(t, cmp.Diff(trip.groupNets(t, source.Group.ID), trip.groupNets(t, target.Group.ID)))
}

func (trip *roundTrip) createFixtures(t *testing.T, groupID uuid.UUID) {
	t.Helper()

	people := trip.people
	person := func(name string) domainuser.User {
		return domainuser.User{ID: people[name], Name: name}
	}
	payer := func(name string, minor int64) domainexpense.Payer {
		return domainexpense.Payer{Person: person(name), PaidMinor: minor}
	}
	participant := func(name string, value string) domainexpense.Participant {
		return domainexpense.Participant{PersonID: people[name], Value: value}
	}

	cases := []domainexpense.Input{
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Airbnb in Alfama",
			Category: category.Lodging, Currency: money.Currency("EUR"), TotalMinor: 9000,
			Date:   time.Date(2026, time.September, 2, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer(trip.dev.Name, 9000)},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, ""), participant("Sam Rivera", ""), participant("Alex Chen", ""),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Time Out Market lunch",
			Category: category.Dining, Currency: money.Currency("EUR"), TotalMinor: 9000,
			Date:   time.Date(2026, time.September, 3, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer(trip.dev.Name, 5000), payer("Sam Rivera", 4000)},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, ""), participant("Sam Rivera", ""), participant("Alex Chen", ""),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Tram tickets",
			Category: category.Transit, Currency: money.Currency("EUR"), TotalMinor: 5000,
			Date:   time.Date(2026, time.September, 4, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer(trip.dev.Name, 5000)},
			Split: domainexpense.SplitInput{Method: split.MethodExact, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, "2500"), participant("Sam Rivera", "1500"), participant("Alex Chen", "1000"),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Wine tasting",
			Category: category.Drinks, Currency: money.Currency("EUR"), TotalMinor: 7777,
			Date:   time.Date(2026, time.September, 5, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer("Sam Rivera", 7777)},
			Split: domainexpense.SplitInput{Method: split.MethodPercent, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, "50"), participant("Sam Rivera", "30"), participant("Alex Chen", "20"),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Museum tickets",
			Category: category.Activities, Currency: money.Currency("EUR"), TotalMinor: 5001,
			Date:   time.Date(2026, time.September, 6, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer("Alex Chen", 5001)},
			Split: domainexpense.SplitInput{Method: split.MethodShares, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, "2"), participant("Sam Rivera", "2"), participant("Alex Chen", "1"),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Late checkout",
			Category: category.Lodging, Currency: money.Currency("EUR"), TotalMinor: 3000,
			Date:   time.Date(2026, time.September, 7, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer("Sam Rivera", 3000)},
			Split: domainexpense.SplitInput{Method: split.MethodAdjustment, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, "-500"), participant("Sam Rivera", "1000"), participant("Alex Chen", "-500"),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Taberna do Mar dinner",
			Category: category.Dining, Currency: money.Currency("EUR"), TotalMinor: 3850,
			Date:   time.Date(2026, time.September, 8, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer(trip.dev.Name, 3850)},
			Split: domainexpense.SplitInput{
				Method:      split.MethodItemized,
				ExtrasMinor: 350,
				Items: []domainexpense.ItemInput{
					{Name: "Bacalhau", AmountMinor: 2000, PersonIDs: []uuid.UUID{people[trip.dev.Name], people["Sam Rivera"]}},
					{Name: "Vinho verde", AmountMinor: 1500, PersonIDs: []uuid.UUID{people["Alex Chen"]}},
				},
			},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Ramen in Tokyo",
			Category: category.Dining, Currency: money.Currency("JPY"), TotalMinor: 4800,
			Date:   time.Date(2026, time.September, 9, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer(trip.dev.Name, 4800)},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, ""), participant("Sam Rivera", ""),
			}},
		},
		{
			Kind: domainexpense.KindExpense, GroupID: groupID, Description: "Cancelled tour",
			Category: category.Activities, Currency: money.Currency("EUR"), TotalMinor: 1200,
			Date:   time.Date(2026, time.September, 10, 0, 0, 0, 0, time.UTC),
			Payers: []domainexpense.Payer{payer("Alex Chen", 1200)},
			Split: domainexpense.SplitInput{Method: split.MethodEqual, Participants: []domainexpense.Participant{
				participant(trip.dev.Name, ""), participant("Alex Chen", ""),
			}},
		},
	}

	for _, input := range cases {
		created, createErr := trip.expenseService.CreateExpense(trip.ctx, expenseservice.CreateExpenseInput{Actor: trip.dev, Expense: input})
		require.NoError(t, createErr)
		if input.Description == "Cancelled tour" {
			_, deleteErr := trip.expenseService.DeleteExpense(trip.ctx, expenseservice.DeleteExpenseInput{Actor: trip.dev, ExpenseID: created.ID})
			require.NoError(t, deleteErr)
		}
	}

	_, err := trip.expenseService.CreatePayment(trip.ctx, expenseservice.CreatePaymentInput{
		Actor: trip.dev,
		Payment: domainexpense.PaymentInput{
			GroupID:      groupID,
			FromPersonID: people["Sam Rivera"],
			ToPersonID:   people[trip.dev.Name],
			Currency:     money.Currency("EUR"),
			AmountMinor:  2500,
			Date:         time.Date(2026, time.September, 11, 0, 0, 0, 0, time.UTC),
			Notes:        "Flights share",
		},
	})
	require.NoError(t, err)
}

func (trip *roundTrip) groupNets(t *testing.T, groupID uuid.UUID) map[string]map[string]int64 {
	t.Helper()

	output, err := trip.balanceService.GetGroupBalances(trip.ctx, balanceservice.GroupBalancesInput{
		GroupID:  groupID,
		ViewerID: trip.dev.ID,
	})
	require.NoError(t, err)

	nets := make(map[string]map[string]int64, len(output.Members))
	for _, member := range output.Members {
		byCurrency := make(map[string]int64, len(member.Balances))
		for _, balance := range member.Balances {
			if balance.AmountMinor == 0 {
				continue
			}
			byCurrency[balance.Currency.String()] = balance.AmountMinor
		}
		nets[member.Person.Name] = byCurrency
	}

	return nets
}
