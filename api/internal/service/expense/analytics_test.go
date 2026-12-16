package expense_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type analyticsRecorderMock struct {
	*domainanalytics.RecorderMock
	*domainanalytics.ExtendedRecorderMock
}

func newAnalyticsRecorderMock(t *testing.T) *analyticsRecorderMock {
	t.Helper()
	return &analyticsRecorderMock{
		RecorderMock:         domainanalytics.NewRecorderMock(t),
		ExtendedRecorderMock: domainanalytics.NewExtendedRecorderMock(t),
	}
}

func TestUpdateExpenseRecordsExpenseEditedOnce(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	recorder := newAnalyticsRecorderMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})
	existing := domainexpense.Expense{
		ID: uuid.MustParse("0195df03-b401-7000-8000-000000008020"), Kind: domainexpense.KindExpense, GroupID: groupID,
		Description: "Dinner at Lupa", Category: domaincategory.Dining, Currency: "USD", TotalMinor: 8420,
		SplitMethod: domainsplit.MethodEqual, Date: date,
		Payers:    []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
		Shares:    []domainexpense.Share{{Person: alex, OwedMinor: 4210}, {Person: sam, OwedMinor: 4210}},
		CreatedBy: alex, UpdatedBy: alex, CreatedAt: date, UpdatedAt: date,
	}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{sam, grandma}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
	repository.EXPECT().UpdateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainexpense.Expense, _ *time.Time, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
		return input, nil
	})
	input := domainexpense.Input{
		Kind: domainexpense.KindExpense, Description: "Dinner at Lupa", Category: domaincategory.Dining,
		Currency: "USD", TotalMinor: 9000, Date: date,
		Payers: []domainexpense.Payer{{Person: sam, PaidMinor: 9000}},
		Split:  domainexpense.SplitInput{Method: domainsplit.MethodExact, Participants: []domainexpense.Participant{{PersonID: sam.ID, Value: "4500"}, {PersonID: grandma.ID, Value: "4500"}}},
		Notes:  "split more",
	}

	inGroup := false
	recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, sam.ID.String(), domainanalytics.EventExpenseEdited, "", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: "exact"}).Once()

	_, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{Actor: sam, ExpenseID: existing.ID, Expense: input})
	require.NoError(t, err)
}

func TestDeleteExpenseRecordsExpenseDeletedOnlyOnSuccess(t *testing.T) {
	t.Parallel()

	existing := domainexpense.Expense{
		ID: uuid.MustParse("0195df03-b401-7000-8000-000000008030"), Kind: domainexpense.KindExpense, GroupID: groupID, SplitMethod: domainsplit.MethodEqual,
		Payers: []domainexpense.Payer{{Person: alex, PaidMinor: 100}},
		Shares: []domainexpense.Share{{Person: sam, OwedMinor: 100}},
	}

	t.Run("success records once", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		recorder := newAnalyticsRecorderMock(t)
		service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
		repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
		repository.EXPECT().SetExpenseDeleted(mock.Anything, mock.Anything, mock.Anything).Return(existing, nil)

		inGroup := true
		recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, alex.ID.String(), domainanalytics.EventExpenseDeleted, "", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: "equal"}).Once()

		_, err := service.DeleteExpense(context.Background(), expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: existing.ID})
		require.NoError(t, err)
	})

	t.Run("failure records nothing", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		recorder := newAnalyticsRecorderMock(t)
		service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
		repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
		repository.EXPECT().SetExpenseDeleted(mock.Anything, mock.Anything, mock.Anything).Return(domainexpense.Expense{}, errors.New("database is down"))

		_, err := service.DeleteExpense(context.Background(), expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: existing.ID})
		require.Error(t, err)
	})
}

func TestSetReceiptRecordsReceiptUploadedOnlyOnSuccess(t *testing.T) {
	t.Parallel()

	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008070")

	t.Run("success records once", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		receipts := expenseservice.NewReceiptStoreMock(t)
		recorder := newAnalyticsRecorderMock(t)
		service := expenseservice.NewExpenseService(repository, receipts, nil, recorder, allowBlockChecker{})
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID}, nil)
		receipts.EXPECT().Save(mock.Anything, mock.Anything).Return(receiptstore.Saved{Path: expenseID.String() + "-new.png", ContentType: "image/png"}, nil)
		repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID, ReceiptPath: expenseID.String() + "-new.png"}, nil)

		recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, alex.ID.String(), domainanalytics.EventReceiptUploaded, "", domainanalytics.EventProperties{}).Once()

		_, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("png")})
		require.NoError(t, err)
	})

	t.Run("failure records nothing", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		receipts := expenseservice.NewReceiptStoreMock(t)
		recorder := newAnalyticsRecorderMock(t)
		service := expenseservice.NewExpenseService(repository, receipts, nil, recorder, allowBlockChecker{})
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID}, nil)
		receipts.EXPECT().Save(mock.Anything, mock.Anything).Return(receiptstore.Saved{Path: expenseID.String() + "-new.png", ContentType: "image/png"}, nil)
		repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, errors.New("database is down"))
		receipts.EXPECT().Delete(mock.Anything, expenseID.String()+"-new.png").Return(nil)

		_, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("png")})
		require.Error(t, err)
	})
}
