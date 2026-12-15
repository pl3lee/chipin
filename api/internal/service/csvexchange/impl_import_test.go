package csvexchange

import (
	"context"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const importFile = "Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Jordan Blake\n" +
	"2026-09-02,Dinner at Lupa,Dining out,60.00,EUR,40.00,-20.00,-20.00\n" +
	"2026-09-03,Alex paid Dev,Payment,20.00,EUR,20.00,-20.00,0.00\n" +
	"2026-09-30,Total balance, , ,EUR,60.00,-40.00,-20.00\n"

func TestPreviewImport(t *testing.T) {
	t.Parallel()

	service, _, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())

	preview, err := service.PreviewImport(testCtx, PreviewImportInput{
		Actor:   me(),
		GroupID: groupID,
		File:    strings.NewReader(importFile),
	})
	require.NoError(t, err)

	want := ImportPreview{
		PeopleColumns: []string{"Alex Chen", "Dev User", "Jordan Blake"},
		RowCount:      2,
		PaymentCount:  1,
		Currencies:    []string{"EUR"},
		SuggestedMapping: []SuggestedMapping{
			{Column: "Alex Chen", PersonID: alexID},
			{Column: "Dev User", PersonID: meID},
			{Column: "Jordan Blake"},
		},
		SampleRows: []ImportPreviewRow{
			{Date: "2026-09-02", Description: "Dinner at Lupa", Category: "Dining out", Cost: "60.00", Currency: "EUR", PaidByColumns: []string{"Alex Chen"}},
			{Date: "2026-09-03", Description: "Alex paid Dev", Category: "Payment", Cost: "20.00", Currency: "EUR", IsPayment: true, PaidByColumns: []string{"Alex Chen"}},
		},
	}
	if diff := cmp.Diff(want, preview); diff != "" {
		t.Errorf("PreviewImport() mismatch (-want +got):\n%s", diff)
	}
}

func TestPreviewImportReturnsPayerColumns(t *testing.T) {
	t.Parallel()

	service, _, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())

	preview, err := service.PreviewImport(testCtx, PreviewImportInput{
		Actor:   me(),
		GroupID: groupID,
		File: strings.NewReader("Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n" +
			"2026-09-02,You paid,Dining out,30.00,EUR,-15.00,15.00\n"),
	})
	require.NoError(t, err)
	require.Len(t, preview.SampleRows, 1)
	require.Equal(t, []string{"Dev User"}, preview.SampleRows[0].PaidByColumns)
}

func TestPreviewImportRejectsMalformedFile(t *testing.T) {
	t.Parallel()

	service, _, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())

	_, err := service.PreviewImport(testCtx, PreviewImportInput{
		Actor:   me(),
		GroupID: groupID,
		File:    strings.NewReader("Date,Description,Cost\n"),
	})
	require.Error(t, err)
	require.Contains(t, err.Error(), "Row 1")
}

func TestImportReconstructsExpensesAndPayments(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	jordanID := uuid.MustParse("0195df03-b401-7000-8000-00000000c0ff")
	withTestIDs(service, jordanID, expenseID, paymentID, activityID)

	expenses.EXPECT().ImportExpenses(mock.Anything, mock.Anything, mock.MatchedBy(func(record domainactivity.NewActivity) bool {
		return record.Kind == domainactivity.KindExpenseCreated &&
			record.GroupID == groupID &&
			record.ActorUserID == meID &&
			record.Payload.ExpenseDescription == "Imported 2 entries from splitwise.csv" &&
			record.Payload.GroupName == "Lisbon trip" &&
			len(record.Recipients) == 0
	}), mock.Anything).RunAndReturn(func(_ context.Context, inputs []domainexpense.Expense, _ domainactivity.NewActivity, people domainexpense.ImportPeople) error {
		wantPeople := domainexpense.ImportPeople{
			ExistingIDs: []uuid.UUID{alexID, meID},
			Placeholders: []domainuser.User{{
				ID: jordanID, Name: "Jordan Blake", CreatedByUserID: meID,
				DefaultCurrency: domainuser.DefaultCurrency, CreatedAt: testNow, UpdatedAt: testNow,
			}},
		}
		if diff := cmp.Diff(wantPeople, people); diff != "" {
			t.Errorf("Import() people mismatch (-want +got):\n%s", diff)
		}
		wantExpense := domainexpense.Expense{
			ID:          expenseID,
			Kind:        domainexpense.KindExpense,
			GroupID:     groupID,
			Description: "Dinner at Lupa",
			Category:    domaincategory.Dining,
			Currency:    "EUR",
			TotalMinor:  6000,
			SplitMethod: domainsplit.MethodExact,
			Date:        time.Date(2026, time.September, 2, 0, 0, 0, 0, time.UTC),
			Repeat:      domainexpense.RepeatNone,
			Payers:      []domainexpense.Payer{{Person: domainuser.User{ID: alexID}, PaidMinor: 6000}},
			Shares: []domainexpense.Share{
				{Person: domainuser.User{ID: meID}, OwedMinor: 2000, Value: "2000"},
				{Person: domainuser.User{ID: alexID}, OwedMinor: 2000, Value: "2000"},
				{Person: domainuser.User{ID: jordanID}, OwedMinor: 2000, Value: "2000"},
			},
			CreatedBy: domainuser.User{ID: meID},
			UpdatedBy: domainuser.User{ID: meID},
			CreatedAt: testNow,
			UpdatedAt: testNow,
		}
		wantPayment := domainexpense.Expense{
			ID:          paymentID,
			Kind:        domainexpense.KindPayment,
			GroupID:     groupID,
			Description: domainexpense.PaymentDescription,
			Category:    domaincategory.Payment,
			Currency:    "EUR",
			TotalMinor:  2000,
			SplitMethod: domainsplit.MethodExact,
			Date:        time.Date(2026, time.September, 3, 0, 0, 0, 0, time.UTC),
			Repeat:      domainexpense.RepeatNone,
			Payers:      []domainexpense.Payer{{Person: domainuser.User{ID: alexID}, PaidMinor: 2000}},
			Shares:      []domainexpense.Share{{Person: domainuser.User{ID: meID}, OwedMinor: 2000, Value: "2000"}},
			CreatedBy:   domainuser.User{ID: meID},
			UpdatedBy:   domainuser.User{ID: meID},
			CreatedAt:   testNow,
			UpdatedAt:   testNow,
		}
		if diff := cmp.Diff([]domainexpense.Expense{wantExpense, wantPayment}, inputs); diff != "" {
			t.Errorf("Import() expenses mismatch (-want +got):\n%s", diff)
		}

		return nil
	})

	imported, err := service.Import(testCtx, ImportInput{
		Actor:    me(),
		GroupID:  groupID,
		File:     strings.NewReader(importFile),
		FileName: "splitwise.csv",
		Mapping: []ColumnMapping{
			{Column: "Alex Chen", PersonID: alexID},
			{Column: "Dev User", PersonID: meID},
			{Column: "Jordan Blake", CreatePlaceholderName: "Jordan Blake"},
		},
	})
	require.NoError(t, err)
	if diff := cmp.Diff(ImportOutput{ImportedCount: 2}, imported); diff != "" {
		t.Errorf("Import() mismatch (-want +got):\n%s", diff)
	}
}

func TestImportReconstructsRowWhereEveryonePaidTheirOwnShare(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())

	expenses.EXPECT().ImportExpenses(mock.Anything, mock.MatchedBy(func(inputs []domainexpense.Expense) bool {
		return cmp.Equal([]domainexpense.Expense{{
			ID:          expenseID,
			Kind:        domainexpense.KindExpense,
			GroupID:     groupID,
			Description: "Everyone paid their own share",
			Category:    domaincategory.Dining,
			Currency:    "EUR",
			TotalMinor:  6000,
			SplitMethod: domainsplit.MethodExact,
			Date:        time.Date(2026, time.September, 2, 0, 0, 0, 0, time.UTC),
			Repeat:      domainexpense.RepeatNone,
			Payers: []domainexpense.Payer{
				{Person: domainuser.User{ID: alexID}, PaidMinor: 2000},
				{Person: domainuser.User{ID: meID}, PaidMinor: 2000},
				{Person: domainuser.User{ID: grandmaID}, PaidMinor: 2000},
			},
			Shares: []domainexpense.Share{
				{Person: domainuser.User{ID: meID}, OwedMinor: 2000, Value: "2000"},
				{Person: domainuser.User{ID: alexID}, OwedMinor: 2000, Value: "2000"},
				{Person: domainuser.User{ID: grandmaID}, OwedMinor: 2000, Value: "2000"},
			},
			CreatedBy: domainuser.User{ID: meID},
			UpdatedBy: domainuser.User{ID: meID},
			CreatedAt: testNow,
			UpdatedAt: testNow,
		}}, inputs)
	}), mock.Anything, mock.Anything).Return(nil)

	imported, err := service.Import(testCtx, ImportInput{
		Actor:   me(),
		GroupID: groupID,
		File: strings.NewReader("Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Jordan Blake\n" +
			"2026-09-02,Everyone paid their own share,Dining out,60.00,EUR,0.00,0.00,0.00\n"),
		Mapping: []ColumnMapping{
			{Column: "Alex Chen", PersonID: alexID},
			{Column: "Dev User", PersonID: meID},
			{Column: "Jordan Blake", PersonID: grandmaID},
		},
	})
	require.NoError(t, err)
	require.Equal(t, ImportOutput{ImportedCount: 1}, imported)
}

func TestImportCreatesOnePlaceholderPerMappedColumn(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	jordanID := uuid.MustParse("0195df03-b401-7000-8000-00000000c0ff")
	samID := uuid.MustParse("0195df03-b401-7000-8000-00000000c0fe")
	withTestIDs(service, jordanID, samID, expenseID, activityID)
	expenses.EXPECT().ImportExpenses(mock.Anything, mock.MatchedBy(func(inputs []domainexpense.Expense) bool {
		return len(inputs) == 1 &&
			len(inputs[0].Payers) == 1 &&
			inputs[0].Payers[0].PaidMinor == 6000 &&
			len(inputs[0].Shares) == 4 &&
			inputs[0].Description == "**** Dinner"
	}), mock.MatchedBy(func(record domainactivity.NewActivity) bool {
		return record.ViaAgent && record.Payload.ExpenseDescription == "Imported 1 entries from ****.csv"
	}), mock.MatchedBy(func(people domainexpense.ImportPeople) bool {
		return len(people.Placeholders) == 2 &&
			people.Placeholders[0].ID == jordanID && people.Placeholders[0].Name == "**** Blake" &&
			people.Placeholders[1].ID == samID && people.Placeholders[1].Name == "Sam Lee"
	})).Return(nil)

	imported, err := service.Import(testCtx, ImportInput{
		Actor:    me(),
		ViaAgent: true,
		GroupID:  groupID,
		FileName: "Shit.csv",
		File: strings.NewReader("Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Shit Blake,Sam Lee\n" +
			"2026-09-02,Shit Dinner,Dining out,60.00,EUR,40.00,-20.00,-10.00,-10.00\n"),
		Mapping: []ColumnMapping{
			{Column: "Alex Chen", PersonID: alexID},
			{Column: "Dev User", PersonID: meID},
			{Column: "Shit Blake", CreatePlaceholderName: "Shit Blake"},
			{Column: "Sam Lee", CreatePlaceholderName: "Sam Lee"},
		},
	})
	require.NoError(t, err)
	require.Equal(t, 1, imported.ImportedCount)
}

func TestImportErrors(t *testing.T) {
	t.Parallel()

	header := "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n"
	bothColumns := []ColumnMapping{{Column: "Alex Chen", PersonID: alexID}, {Column: "Dev User", PersonID: meID}}

	cases := []struct {
		name    string
		file    string
		mapping []ColumnMapping
		deleted bool
		wantErr error
		wantMsg string
	}{
		{
			name:    "unmapped column",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.00\n",
			mapping: []ColumnMapping{{Column: "Alex Chen", PersonID: alexID}},
			wantErr: ErrInvalidMapping,
			wantMsg: "every person column needs a mapping, \"Dev User\" has none",
		},
		{
			name:    "unknown column",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.00\n",
			mapping: []ColumnMapping{{Column: "Alex Chen", PersonID: alexID}, {Column: "Dev User", PersonID: meID}, {Column: "Nobody"}},
			wantErr: ErrInvalidMapping,
			wantMsg: "column \"Nobody\" is not in the file",
		},
		{
			name:    "person outside the group",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.00\n",
			mapping: []ColumnMapping{{Column: "Alex Chen", PersonID: alexID}, {Column: "Dev User", PersonID: uuid.MustParse("0195df03-b401-7000-8000-00000000c0ee")}},
			wantErr: ErrPersonNotMember,
			wantMsg: "column \"Dev User\" maps to a person who is not a current member of this group",
		},
		{
			name:    "unknown currency",
			file:    "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n2026-09-02,Dinner,Dining out,60.00,EURO,30.00,-30.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: currency \"EURO\" is not an ISO 4217 code",
		},
		{
			name:    "cost with too many decimals",
			file:    "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n2026-09-02,Dinner,Dining out,60.001,EUR,30.00,-30.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: cost \"60.001\" is not a EUR amount",
		},
		{
			name:    "net with too many decimals",
			file:    "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.001\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: Dev User's net \"-30.001\" is not a EUR amount",
		},
		{
			name:    "nets do not add up",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-20.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: nets add up to 10.00, not zero",
		},
		{
			name: "invalid payment prevents all expenses and placeholders from being written",
			file: "Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Jordan Blake\n" +
				"2026-09-01,Valid expense,Dining out,60.00,EUR,40.00,-20.00,-20.00\n" +
				"2026-09-02,Someone paid,Payment,60.00,EUR,30.00,30.00,-60.00\n",
			mapping: []ColumnMapping{
				{Column: "Alex Chen", PersonID: alexID},
				{Column: "Dev User", PersonID: meID},
				{Column: "Jordan Blake", CreatePlaceholderName: "Jordan Blake"},
			},
			wantErr: ErrInvalidRow,
			wantMsg: "Row 3: a payment needs exactly one sender and one receiver, this row has 2 and 1",
		},
		{
			name:    "payment amount does not match the cost",
			file:    header + "2026-09-02,Someone paid,Payment,60.00,EUR,10.00,-10.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: a payment of 60.00 needs nets of 60.00 and -60.00, this row has 10.00 and -10.00",
		},
		{
			name:    "blank lines do not shift the row number",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.00\n" + "\n" + "2026-09-03,Bad,Dining out,60.00,EUR,30.00,-20.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 4: nets add up to 10.00, not zero",
		},
		{
			name:    "negative cost",
			file:    header + "2026-09-02,Dinner,Dining out,-60.00,EUR,30.00,-30.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "Row 2: cost must be positive, got \"-60.00\"",
		},
		{
			name:    "person who deleted their account",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.00\n",
			mapping: bothColumns,
			deleted: true,
			wantErr: ErrPersonDeleted,
			wantMsg: "column \"Alex Chen\" maps to a person who deleted their account",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Parallel()

			service, _, groups := newTestService(t)
			group := lisbonGroup()
			if tc.deleted {
				group.Members[1].User.DeletedAt = testNow
				group.Members[1].User.Name = domainuser.DeletedPersonName
			}
			expectGroup(t, groups, me(), group)

			_, err := service.Import(testCtx, ImportInput{
				Actor:   me(),
				GroupID: groupID,
				File:    strings.NewReader(tc.file),
				Mapping: tc.mapping,
			})
			require.ErrorIs(t, err, tc.wantErr)
			require.Contains(t, err.Error(), tc.wantMsg)
		})
	}
}
