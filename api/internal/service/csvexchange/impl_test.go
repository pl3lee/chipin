package csvexchange

import (
	"bytes"
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/pl3lee/chipin/api/internal/domain/splitwisecsv"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	testCtx     = context.Background()
	testNow     = time.Date(2026, time.November, 26, 9, 30, 0, 0, time.UTC)
	meID        = uuid.MustParse("0195df03-b401-7000-8000-00000000c001")
	alexID      = uuid.MustParse("0195df03-b401-7000-8000-00000000c002")
	grandmaID   = uuid.MustParse("0195df03-b401-7000-8000-00000000c003")
	groupID     = uuid.MustParse("0195df03-b401-7000-8000-00000000c004")
	expenseID   = uuid.MustParse("0195df03-b401-7000-8000-00000000c005")
	paymentID   = uuid.MustParse("0195df03-b401-7000-8000-00000000c006")
	activityID  = uuid.MustParse("0195df03-b401-7000-8000-00000000c007")
	createdAt   = time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC)
	listExpense = time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC)
)

func me() domainuser.User {
	return domainuser.User{ID: meID, Name: "Dev User", Email: "dev@chipin.local", HasIdentity: true}
}

func alex() domainuser.User {
	return domainuser.User{ID: alexID, Name: "Alex Chen", Email: "alex@example.com", HasIdentity: true}
}

func grandma() domainuser.User {
	return domainuser.User{ID: grandmaID, Name: "Grandma", CreatedByUserID: meID}
}

func lisbonGroup() domaingroup.Group {
	return domaingroup.Group{
		ID:              groupID,
		Name:            "Lisbon trip",
		Kind:            domaingroup.KindTrip,
		DefaultCurrency: "EUR",
		SimplifyDebts:   true,
		Members: []domaingroup.Member{
			{User: me()},
			{User: alex()},
			{User: grandma()},
		},
	}
}

func newTestService(t *testing.T) (*ExchangeServiceImpl, *ExpenseRepositoryMock, *GroupServiceMock) {
	t.Helper()

	expenses := NewExpenseRepositoryMock(t)
	groups := NewGroupServiceMock(t)
	service := NewExchangeService(expenses, groups)
	service.now = func() time.Time { return testNow }
	withTestIDs(service, expenseID, paymentID, activityID)

	return service, expenses, groups
}

func withTestIDs(service *ExchangeServiceImpl, ids ...uuid.UUID) {
	service.newID = func() (uuid.UUID, error) {
		next := ids[0]
		ids = ids[1:]

		return next, nil
	}

}

func expectGroup(t *testing.T, groups *GroupServiceMock, actor domainuser.User, group domaingroup.Group) {
	t.Helper()

	groups.EXPECT().GetGroup(mock.Anything, groupservice.GetGroupInput{UserID: actor.ID, GroupID: group.ID}).
		Return(groupservice.GetGroupOutput{Group: group}, nil)
}

func sampleExpense() domainexpense.Expense {
	return domainexpense.Expense{
		ID:          expenseID,
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    "EUR",
		TotalMinor:  6000,
		SplitMethod: domainsplit.MethodEqual,
		Date:        listExpense,
		Payers: []domainexpense.Payer{
			{Person: alex(), PaidMinor: 6000},
		},
		Shares: []domainexpense.Share{
			{Person: me(), OwedMinor: 3000},
			{Person: alex(), OwedMinor: 3000},
		},
		CreatedBy: alex(),
		UpdatedBy: alex(),
		CreatedAt: createdAt,
		UpdatedAt: createdAt,
	}
}

func samplePayment() domainexpense.Expense {
	return domainexpense.Expense{
		ID:          paymentID,
		Kind:        domainexpense.KindPayment,
		GroupID:     groupID,
		Description: domainexpense.PaymentDescription,
		Category:    domaincategory.Payment,
		Currency:    "EUR",
		TotalMinor:  2000,
		SplitMethod: domainsplit.MethodExact,
		Date:        listExpense.AddDate(0, 0, 1),
		Payers: []domainexpense.Payer{
			{Person: me(), PaidMinor: 2000},
		},
		Shares: []domainexpense.Share{
			{Person: alex(), OwedMinor: 2000},
		},
		CreatedBy: me(),
		UpdatedBy: me(),
		CreatedAt: createdAt,
		UpdatedAt: createdAt,
	}
}

func TestExportGroup(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	expenses.EXPECT().ListExpenses(mock.Anything, domainexpense.ListQuery{
		ActorUserID:           meID,
		GroupID:               groupID,
		IncludeConversionLegs: true,
		Limit:                 exportPageSize,
	}).Return(domainexpense.Page{Expenses: []domainexpense.Expense{samplePayment(), sampleExpense()}}, nil)

	exported, err := service.Export(testCtx, ExportInput{Actor: me(), GroupID: groupID})
	require.NoError(t, err)

	want := ExportOutput{
		Filename: "chipin-lisbon-trip-2026-11-26.csv",
		Content: []byte("Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n" +
			"2026-11-20,Dinner at Lupa,Dining,60.00,EUR,30.00,-30.00\n" +
			"2026-11-21,Payment,Payment,20.00,EUR,-20.00,20.00\n"),
	}
	if diff := cmp.Diff(want, exported); diff != "" {
		t.Errorf("Export() mismatch (-want +got):\n%s", diff)
	}
}

func TestExportWithClashingNamesRoundTrips(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	deletedOne := domainuser.User{ID: grandmaID, Name: "Deleted user", DeletedAt: createdAt}
	deletedTwo := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c008"), Name: "Deleted user", DeletedAt: createdAt}
	expense := sampleExpense()
	expense.Payers = []domainexpense.Payer{{Person: me(), PaidMinor: 6000}}
	alexOne := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c009"), Name: "Alex"}
	alexTwo := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c010"), Name: "Alex"}
	alexNumbered := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c011"), Name: "Alex (2)"}
	expense.Shares = []domainexpense.Share{
		{Person: deletedOne, OwedMinor: 2000},
		{Person: deletedTwo, OwedMinor: 1000},
		{Person: alexOne, OwedMinor: 1000},
		{Person: alexTwo, OwedMinor: 1000},
		{Person: alexNumbered, OwedMinor: 1000},
	}
	expenses.EXPECT().ListExpenses(mock.Anything, domainexpense.ListQuery{
		ActorUserID:           meID,
		GroupID:               groupID,
		IncludeConversionLegs: true,
		Limit:                 exportPageSize,
	}).Return(domainexpense.Page{Expenses: []domainexpense.Expense{expense}}, nil)

	exported, err := service.Export(testCtx, ExportInput{Actor: me(), GroupID: groupID})
	require.NoError(t, err)

	parsed, err := splitwisecsv.Parse(bytes.NewReader(exported.Content))
	require.NoError(t, err)
	require.Equal(t, []string{"Alex", "Alex (3)", "Alex (2)", "Deleted user", "Deleted user (2)", "Dev User"}, parsed.People)
}

// TestExportWritesAConversionLegAsPairwisePayments covers a converted leg that
// spans several people: a payment row carries one sender and one receiver, so
// the export writes the pairs behind the leg instead.
func TestExportWritesAConversionLegAsPairwisePayments(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	converted := domainexpense.Expense{
		ID:          uuid.MustParse("0195df03-b401-7000-8000-00000000c0cc"),
		Kind:        domainexpense.KindConversion,
		GroupID:     groupID,
		Description: "Converted to CAD",
		Category:    domaincategory.General,
		Currency:    "CAD",
		TotalMinor:  9000,
		SplitMethod: domainsplit.MethodExact,
		Date:        listExpense,
		Payers: []domainexpense.Payer{
			{Person: me(), PaidMinor: 9000},
		},
		Shares: []domainexpense.Share{
			{Person: alex(), OwedMinor: 3000},
			{Person: grandma(), OwedMinor: 6000},
		},
		CreatedBy: me(),
		UpdatedBy: me(),
		CreatedAt: createdAt,
		UpdatedAt: createdAt,
	}
	expenses.EXPECT().ListExpenses(mock.Anything, domainexpense.ListQuery{
		ActorUserID:           meID,
		GroupID:               groupID,
		IncludeConversionLegs: true,
		Limit:                 exportPageSize,
	}).Return(domainexpense.Page{Expenses: []domainexpense.Expense{converted}}, nil)

	exported, err := service.Export(testCtx, ExportInput{Actor: me(), GroupID: groupID})
	require.NoError(t, err)

	want := ExportOutput{
		Filename: "chipin-lisbon-trip-2026-11-26.csv",
		Content: []byte(`Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Grandma
2026-11-20,Converted to CAD,Payment,60.00,CAD,0.00,60.00,-60.00
2026-11-20,Converted to CAD,Payment,30.00,CAD,-30.00,30.00,0.00
`),
	}
	if diff := cmp.Diff(want, exported); diff != "" {
		t.Errorf("Export() mismatch (-want +got):\n%s", diff)
	}
}

func TestExportAllPagesThroughEveryEntry(t *testing.T) {
	t.Parallel()

	service, expenses, _ := newTestService(t)
	older := sampleExpense()
	older.ID = uuid.MustParse("0195df03-b401-7000-8000-00000000c0aa")
	older.Date = listExpense.AddDate(0, 0, -3)
	newer := samplePayment()
	expenses.EXPECT().ListExpenses(mock.Anything, domainexpense.ListQuery{
		ActorUserID:           meID,
		IncludeConversionLegs: true,
		Limit:                 exportPageSize,
	}).Return(domainexpense.Page{Expenses: []domainexpense.Expense{newer}, NextCursor: &domainexpense.Cursor{ID: newer.ID}}, nil)
	expenses.EXPECT().ListExpenses(mock.Anything, domainexpense.ListQuery{
		ActorUserID:           meID,
		IncludeConversionLegs: true,
		Limit:                 exportPageSize,
		Cursor:                &domainexpense.Cursor{ID: newer.ID},
	}).Return(domainexpense.Page{Expenses: []domainexpense.Expense{older}}, nil)

	exported, err := service.Export(testCtx, ExportInput{Actor: me()})
	require.NoError(t, err)

	want := ExportOutput{
		Filename: "chipin-all-2026-11-26.csv",
		Content: []byte("Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n" +
			"2026-11-17,Dinner at Lupa,Dining,60.00,EUR,30.00,-30.00\n" +
			"2026-11-21,Payment,Payment,20.00,EUR,-20.00,20.00\n"),
	}
	if diff := cmp.Diff(want, exported); diff != "" {
		t.Errorf("Export() mismatch (-want +got):\n%s", diff)
	}
}

func TestExportEmptyGroupWritesMemberColumns(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	expenses.EXPECT().ListExpenses(mock.Anything, mock.Anything).
		Return(domainexpense.Page{Expenses: []domainexpense.Expense{}}, nil)

	exported, err := service.Export(testCtx, ExportInput{Actor: me(), GroupID: groupID})
	require.NoError(t, err)

	want := ExportOutput{
		Filename: "chipin-lisbon-trip-2026-11-26.csv",
		Content:  []byte("Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Grandma\n"),
	}
	if diff := cmp.Diff(want, exported); diff != "" {
		t.Errorf("Export() mismatch (-want +got):\n%s", diff)
	}
}

func TestExportNothingToExport(t *testing.T) {
	t.Parallel()

	service, expenses, _ := newTestService(t)
	expenses.EXPECT().ListExpenses(mock.Anything, mock.Anything).
		Return(domainexpense.Page{Expenses: []domainexpense.Expense{}}, nil)

	_, err := service.Export(testCtx, ExportInput{Actor: me()})
	require.ErrorIs(t, err, ErrNothingToExport)
}

func TestExportMissingGroup(t *testing.T) {
	t.Parallel()

	service, _, groups := newTestService(t)
	groups.EXPECT().GetGroup(mock.Anything, groupservice.GetGroupInput{UserID: meID, GroupID: groupID}).
		Return(groupservice.GetGroupOutput{}, domaingroup.ErrGroupNotFound)

	_, err := service.Export(testCtx, ExportInput{Actor: me(), GroupID: groupID})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}
