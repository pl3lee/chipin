package expense_test

import (
	"context"
	"errors"
	"testing"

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

type expenseAnalyticsCall struct {
	distinctID string
	event      domainanalytics.Event
	properties domainanalytics.EventProperties
}

type fakeExpenseRecorder struct {
	events []expenseAnalyticsCall
}

func (r *fakeExpenseRecorder) SignedUp(context.Context, string, domainanalytics.SignedUpProperties) {}
func (r *fakeExpenseRecorder) GroupCreated(context.Context, string, domainanalytics.GroupCreatedProperties) {
}
func (r *fakeExpenseRecorder) ExpenseAdded(context.Context, string, domainanalytics.ExpenseAddedProperties) {
}
func (r *fakeExpenseRecorder) SettleUpRecorded(context.Context, string)                      {}
func (r *fakeExpenseRecorder) CaptureException(context.Context, domainanalytics.ServerError) {}
func (r *fakeExpenseRecorder) Close(context.Context) error                                   { return nil }
func (r *fakeExpenseRecorder) RecordEvent(_ context.Context, distinctID string, event domainanalytics.Event, _ string, properties domainanalytics.EventProperties) {
	r.events = append(r.events, expenseAnalyticsCall{distinctID: distinctID, event: event, properties: properties})
}

func TestUpdateExpenseRecordsExpenseEditedOnce(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	recorder := &fakeExpenseRecorder{}
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder)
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
	repository.EXPECT().UpdateExpense(mock.Anything, mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainexpense.Expense, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
		return input, nil
	})
	input := domainexpense.Input{
		Kind: domainexpense.KindExpense, Description: "Dinner at Lupa", Category: domaincategory.Dining,
		Currency: "USD", TotalMinor: 9000, Date: date,
		Payers: []domainexpense.Payer{{Person: sam, PaidMinor: 9000}},
		Split:  domainexpense.SplitInput{Method: domainsplit.MethodExact, Participants: []domainexpense.Participant{{PersonID: sam.ID, Value: "4500"}, {PersonID: grandma.ID, Value: "4500"}}},
		Notes:  "split more",
	}

	_, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{Actor: sam, ExpenseID: existing.ID, Expense: input})
	require.NoError(t, err)
	require.Len(t, recorder.events, 1)
	require.Equal(t, domainanalytics.EventExpenseEdited, recorder.events[0].event)
	require.Equal(t, sam.ID.String(), recorder.events[0].distinctID)
	require.NotNil(t, recorder.events[0].properties.InGroup)
	require.False(t, *recorder.events[0].properties.InGroup)
	require.Equal(t, "exact", recorder.events[0].properties.SplitMethod)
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
		recorder := &fakeExpenseRecorder{}
		service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder)
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
		repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
		repository.EXPECT().SetExpenseDeleted(mock.Anything, mock.Anything, mock.Anything).Return(existing, nil)

		_, err := service.DeleteExpense(context.Background(), expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: existing.ID})
		require.NoError(t, err)
		require.Len(t, recorder.events, 1)
		require.Equal(t, domainanalytics.EventExpenseDeleted, recorder.events[0].event)
		require.Equal(t, alex.ID.String(), recorder.events[0].distinctID)
		require.Equal(t, "equal", recorder.events[0].properties.SplitMethod)
	})

	t.Run("failure records nothing", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		recorder := &fakeExpenseRecorder{}
		service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder)
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
		repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
		repository.EXPECT().SetExpenseDeleted(mock.Anything, mock.Anything, mock.Anything).Return(domainexpense.Expense{}, errors.New("database is down"))

		_, err := service.DeleteExpense(context.Background(), expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: existing.ID})
		require.Error(t, err)
		require.Empty(t, recorder.events)
	})
}

func TestSetReceiptRecordsReceiptUploadedOnlyOnSuccess(t *testing.T) {
	t.Parallel()

	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008070")

	t.Run("success records once", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		receipts := expenseservice.NewReceiptStoreMock(t)
		recorder := &fakeExpenseRecorder{}
		service := expenseservice.NewExpenseService(repository, receipts, nil, recorder)
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID}, nil)
		receipts.EXPECT().Save(mock.Anything, mock.Anything).Return(receiptstore.Saved{Path: expenseID.String() + "-new.png", ContentType: "image/png"}, nil)
		repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID, ReceiptPath: expenseID.String() + "-new.png"}, nil)

		_, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("png")})
		require.NoError(t, err)
		require.Len(t, recorder.events, 1)
		require.Equal(t, domainanalytics.EventReceiptUploaded, recorder.events[0].event)
		require.Equal(t, alex.ID.String(), recorder.events[0].distinctID)
	})

	t.Run("failure records nothing", func(t *testing.T) {
		t.Parallel()

		repository := expenseservice.NewExpenseRepositoryMock(t)
		receipts := expenseservice.NewReceiptStoreMock(t)
		recorder := &fakeExpenseRecorder{}
		service := expenseservice.NewExpenseService(repository, receipts, nil, recorder)
		repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID}, nil)
		receipts.EXPECT().Save(mock.Anything, mock.Anything).Return(receiptstore.Saved{Path: expenseID.String() + "-new.png", ContentType: "image/png"}, nil)
		repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, errors.New("database is down"))
		receipts.EXPECT().Delete(mock.Anything, expenseID.String()+"-new.png").Return(nil)

		_, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("png")})
		require.Error(t, err)
		require.Empty(t, recorder.events)
	})
}
