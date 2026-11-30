package csvexchange

import (
	"context"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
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
	}
	if diff := cmp.Diff(want, preview); diff != "" {
		t.Errorf("PreviewImport() mismatch (-want +got):\n%s", diff)
	}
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
	require.Contains(t, err.Error(), "line 1")
}

func TestImportReconstructsExpensesAndPayments(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	jordanID := uuid.MustParse("0195df03-b401-7000-8000-00000000c0ff")
	groups.EXPECT().AddMember(mock.Anything, groupservice.AddMemberInput{
		UserID:  meID,
		GroupID: groupID,
		Name:    "Jordan Blake",
	}).Return(groupservice.AddMemberOutput{Member: domaingroup.Member{User: domainuser.User{
		ID: jordanID, Name: "Jordan Blake", CreatedByUserID: meID,
	}}}, nil)

	expenses.EXPECT().CreateExpenses(mock.Anything, mock.Anything, mock.MatchedBy(func(record domainactivity.NewActivity) bool {
		return record.Kind == domainactivity.KindExpenseCreated &&
			record.GroupID == groupID &&
			record.ActorUserID == meID &&
			record.Payload.ExpenseDescription == "Imported 2 entries from splitwise.csv" &&
			record.Payload.GroupName == "Lisbon trip" &&
			cmp.Equal([]uuid.UUID{meID, alexID, grandmaID}, record.Recipients)
	})).RunAndReturn(func(_ context.Context, inputs []domainexpense.Expense, _ domainactivity.NewActivity) error {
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

	expenses.EXPECT().CreateExpenses(mock.Anything, mock.MatchedBy(func(inputs []domainexpense.Expense) bool {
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
	}), mock.Anything).Return(nil)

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
	groups.EXPECT().AddMember(mock.Anything, mock.MatchedBy(func(input groupservice.AddMemberInput) bool {
		return input.Name == "Jordan Blake" && input.ViaAgent
	})).Return(groupservice.AddMemberOutput{Member: domaingroup.Member{User: domainuser.User{ID: jordanID, Name: "Jordan Blake"}}}, nil).Once()
	groups.EXPECT().AddMember(mock.Anything, mock.MatchedBy(func(input groupservice.AddMemberInput) bool {
		return input.Name == "Sam Lee" && input.ViaAgent
	})).Return(groupservice.AddMemberOutput{Member: domaingroup.Member{User: domainuser.User{ID: samID, Name: "Sam Lee"}}}, nil).Once()
	expenses.EXPECT().CreateExpenses(mock.Anything, mock.MatchedBy(func(inputs []domainexpense.Expense) bool {
		return len(inputs) == 1 &&
			len(inputs[0].Payers) == 1 &&
			inputs[0].Payers[0].PaidMinor == 6000 &&
			len(inputs[0].Shares) == 4
	}), mock.MatchedBy(func(record domainactivity.NewActivity) bool {
		return record.ViaAgent
	})).Return(nil)

	imported, err := service.Import(testCtx, ImportInput{
		Actor:    me(),
		ViaAgent: true,
		GroupID:  groupID,
		File: strings.NewReader("Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Jordan Blake,Sam Lee\n" +
			"2026-09-02,Dinner,Dining out,60.00,EUR,40.00,-20.00,-10.00,-10.00\n"),
		Mapping: []ColumnMapping{
			{Column: "Alex Chen", PersonID: alexID},
			{Column: "Dev User", PersonID: meID},
			{Column: "Jordan Blake", CreatePlaceholderName: "Jordan Blake"},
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
		name     string
		file     string
		mapping  []ColumnMapping
		creation []string
		deleted  bool
		wantErr  error
		wantMsg  string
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
			wantMsg: "line 2: currency \"EURO\" is not an ISO 4217 code",
		},
		{
			name:    "cost with too many decimals",
			file:    "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n2026-09-02,Dinner,Dining out,60.001,EUR,30.00,-30.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "line 2: cost \"60.001\" is not a EUR amount",
		},
		{
			name:    "net with too many decimals",
			file:    "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-30.001\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "line 2: Dev User's net \"-30.001\" is not a EUR amount",
		},
		{
			name:    "nets do not add up",
			file:    header + "2026-09-02,Dinner,Dining out,60.00,EUR,30.00,-20.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "line 2: nets add up to 10.00, not zero",
		},
		{
			name: "payment with two senders",
			file: "Date,Description,Category,Cost,Currency,Alex Chen,Dev User,Jordan Blake\n" +
				"2026-09-02,Someone paid,Payment,60.00,EUR,30.00,30.00,-60.00\n",
			mapping: []ColumnMapping{
				{Column: "Alex Chen", PersonID: alexID},
				{Column: "Dev User", PersonID: meID},
				{Column: "Jordan Blake", CreatePlaceholderName: "Jordan Blake"},
			},
			creation: []string{"Jordan Blake"},
			wantErr:  ErrInvalidRow,
			wantMsg:  "line 2: a payment needs exactly one sender and one receiver, this row has 2 and 1",
		},
		{
			name:    "payment amount does not match the cost",
			file:    header + "2026-09-02,Someone paid,Payment,60.00,EUR,10.00,-10.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "line 2: a payment of 60.00 needs nets of 60.00 and -60.00, this row has 10.00 and -10.00",
		},
		{
			name:    "negative cost",
			file:    header + "2026-09-02,Dinner,Dining out,-60.00,EUR,30.00,-30.00\n",
			mapping: bothColumns,
			wantErr: ErrInvalidRow,
			wantMsg: "line 2: cost must be positive, got \"-60.00\"",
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
			for index, name := range tc.creation {
				groups.EXPECT().AddMember(mock.Anything, mock.MatchedBy(func(input groupservice.AddMemberInput) bool {
					return input.Name == name
				})).Return(groupservice.AddMemberOutput{Member: domaingroup.Member{User: domainuser.User{
					ID: uuid.MustParse(fmt.Sprintf("0195df03-b401-7000-8000-00000000d0%02d", index)), Name: name,
				}}}, nil)
			}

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
