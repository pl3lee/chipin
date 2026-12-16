package expense_test

import (
	"bytes"
	"context"
	"errors"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"io"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	alex    = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008001"), Name: "Alex Rivera", Email: "alex@example.com"}
	sam     = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008002"), Name: "Sam Chen", Email: "sam@example.com"}
	grandma = domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008003"), Name: "Grandma"}
	groupID = uuid.MustParse("0195df03-b401-7000-8000-000000008004")
	date    = time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC)
)

func equalSplitInput() domainexpense.Input {
	return domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  8420,
		Date:        date,
		Notes:       "with friends",
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{{PersonID: alex.ID}, {PersonID: sam.ID}},
		},
	}
}

func newRecorder(t *testing.T) *domainanalytics.RecorderMock {
	t.Helper()

	return domainanalytics.NewRecorderMock(t)
}

func TestCreateExpenseGroupExpense(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	receipts := expenseservice.NewReceiptStoreMock(t)
	recorder := newRecorder(t)
	recorder.EXPECT().ExpenseAdded(mock.Anything, alex.ID.String(), domainanalytics.ExpenseAddedProperties{InGroup: true, SplitMethod: "equal"}).Once()
	service := expenseservice.NewExpenseService(repository, receipts, nil, recorder, allowBlockChecker{})

	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotExpense domainexpense.Expense
	var gotActivity domainactivity.NewActivity
	repository.EXPECT().CreateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.Expense, _ *domainexpense.ScheduleInput, record domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotExpense = input
			gotActivity = record
			created := input
			created.CreatedBy = alex
			created.UpdatedBy = alex
			created.Shares[0].Person = alex
			created.Shares[1].Person = sam
			created.Payers[0].Person = alex

			return created, nil
		})

	ctx, changes := moderation.Track(context.Background(), nil)
	input := equalSplitInput()
	input.Description = "Dinner at Lupa, SHIT!"
	input.Notes = "Café, shit."
	created, err := service.CreateExpense(ctx, expenseservice.CreateExpenseInput{
		Actor:   alex,
		Expense: input,
	})
	require.NoError(t, err)
	require.Equal(t, "Dinner at Lupa, ****!", created.Description)
	require.Equal(t, "Café, ****.", created.Notes)
	require.Equal(t, "expense_description, expense_notes", changes.Fields())

	require.Equal(t, domainexpense.KindExpense, gotExpense.Kind)
	require.Equal(t, groupID, gotExpense.GroupID)
	require.Equal(t, int64(8420), gotExpense.TotalMinor)
	require.Equal(t, []int64{4210, 4210}, owedShares(gotExpense.Shares))
	require.Equal(t, alex.ID, gotExpense.CreatedBy.ID)

	require.Equal(t, domainactivity.KindExpenseCreated, gotActivity.Kind)
	require.Equal(t, alex.ID, gotActivity.ActorUserID)
	require.False(t, gotActivity.ViaAgent)
	require.Equal(t, groupID, gotActivity.GroupID)
	require.Equal(t, gotExpense.ID, gotActivity.ExpenseID)
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID}, gotActivity.Recipients)
	require.Equal(t, "Dinner at Lupa, ****!", gotActivity.Payload.ExpenseDescription)
	require.Equal(t, int64(8420), *gotActivity.Payload.TotalMinor)
	require.Equal(t, "USD", gotActivity.Payload.Currency)
}

func TestCreateExpenseGuessesCategory(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	recorder := newRecorder(t)
	recorder.EXPECT().ExpenseAdded(mock.Anything, alex.ID.String(), domainanalytics.ExpenseAddedProperties{InGroup: true, SplitMethod: "equal"}).Once()
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})

	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
	repository.EXPECT().CreateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.Expense, _ *domainexpense.ScheduleInput, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
			return input, nil
		})

	input := equalSplitInput()
	input.Category = ""
	input.Description = "Sushi with the team"
	created, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.NoError(t, err)
	require.Equal(t, domaincategory.Dining, created.Category)
}

func TestCreateExpenseDirectRequiresActorInvolved(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	input := equalSplitInput()
	input.GroupID = uuid.Nil
	input.Payers = []domainexpense.Payer{{Person: sam, PaidMinor: 8420}}
	input.Split = domainexpense.SplitInput{
		Method:       domainsplit.MethodEqual,
		Participants: []domainexpense.Participant{{PersonID: sam.ID}, {PersonID: grandma.ID}},
	}
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{sam, grandma}, nil)

	_, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.ErrorIs(t, err, domainexpense.ErrNotInvolved)
}

func TestCreateExpenseGroupRejectsNonMember(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	input := equalSplitInput()
	input.Split.Participants = append(input.Split.Participants, domainexpense.Participant{PersonID: grandma.ID})
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam, grandma}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	_, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.ErrorIs(t, err, domainexpense.ErrPersonNotInGroup)
	require.Equal(t, "Grandma is not a current member of this group", err.Error())
}

func TestCreateExpenseActorNotGroupMember(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{sam.ID}, nil)

	_, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: equalSplitInput()})
	require.ErrorIs(t, err, domainexpense.ErrGroupNotFound)
}

func TestCreateExpenseStartsRecurringSchedule(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	recorder := newRecorder(t)
	recorder.EXPECT().ExpenseAdded(mock.Anything, alex.ID.String(), domainanalytics.ExpenseAddedProperties{InGroup: true, SplitMethod: "equal"}).Once()
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})

	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotSchedule *domainexpense.ScheduleInput
	repository.EXPECT().CreateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(_ context.Context, input domainexpense.Expense, schedule *domainexpense.ScheduleInput, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotSchedule = schedule
			created := input
			created.Repeat = domainexpense.RepeatMonthly
			created.RecurringScheduleID = schedule.ID

			return created, nil
		})

	input := equalSplitInput()
	input.Repeat = domainexpense.RepeatMonthly
	returned, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.NoError(t, err)
	require.NotNil(t, gotSchedule)
	require.Equal(t, returned.ID, gotSchedule.TemplateExpenseID)
	require.Equal(t, domainexpense.RepeatMonthly, gotSchedule.Frequency)
	require.Equal(t, time.Date(2026, time.December, 20, 0, 0, 0, 0, time.UTC), gotSchedule.NextDate)
	require.Equal(t, alex.ID, gotSchedule.CreatedByUserID)
	require.Equal(t, gotSchedule.ID, returned.RecurringScheduleID)
}

func TestUpdateExpenseRejectsStaleExpectedUpdatedAt(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	existing := domainexpense.Expense{
		ID:          uuid.MustParse("0195df03-b401-7000-8000-000000008021"),
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    "USD",
		TotalMinor:  8420,
		SplitMethod: domainsplit.MethodEqual,
		Date:        date,
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
		Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 8420}},
		CreatedBy:   alex,
		UpdatedBy:   alex,
		CreatedAt:   date,
		UpdatedAt:   date,
	}
	repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: alex.ID, ExpenseID: existing.ID, IncludeDeleted: true}).Return(existing, nil)

	stale := date.Add(time.Hour)
	_, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{
		Actor:             alex,
		ExpenseID:         existing.ID,
		ExpectedUpdatedAt: &stale,
		Expense:           domainexpense.Input{Kind: domainexpense.KindExpense},
	})
	require.ErrorIs(t, err, domainexpense.ErrExpenseChanged)
}

func TestUpdateExpenseRecordsChangedFields(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	existing := domainexpense.Expense{
		ID:          uuid.MustParse("0195df03-b401-7000-8000-000000008020"),
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    "USD",
		TotalMinor:  8420,
		SplitMethod: domainsplit.MethodEqual,
		Date:        date,
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
		Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 4210}, {Person: sam, OwedMinor: 4210}},
		CreatedBy:   alex,
		UpdatedBy:   alex,
		CreatedAt:   date,
		UpdatedAt:   date,
	}
	repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: sam.ID, ExpenseID: existing.ID, IncludeDeleted: true}).Return(existing, nil)
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{sam, grandma}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotActivity domainactivity.NewActivity
	repository.EXPECT().UpdateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.Expense, _ *time.Time, record domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotActivity = record
			return input, nil
		})

	input := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    "USD",
		TotalMinor:  9000,
		Date:        date,
		Payers:      []domainexpense.Payer{{Person: sam, PaidMinor: 9000}},
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodExact,
			Participants: []domainexpense.Participant{{PersonID: sam.ID, Value: "4500"}, {PersonID: grandma.ID, Value: "4500"}},
		},
		Notes: "split more",
	}
	updated, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{
		Actor:     sam,
		ExpenseID: existing.ID,
		Expense:   input,
	})
	require.NoError(t, err)
	require.Equal(t, existing.ID, updated.ID)
	require.Equal(t, []string{"amount", "payers", "split", "notes", "group"}, gotActivity.Payload.ChangedFields)
	require.Equal(t, domainactivity.KindExpenseUpdated, gotActivity.Kind)
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID, grandma.ID}, gotActivity.Recipients)
	require.Equal(t, sam.ID, gotActivity.ActorUserID)
	require.Equal(t, existing.CreatedBy, updated.CreatedBy)
}

func TestDeleteExpense(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	existing := domainexpense.Expense{
		ID:      uuid.MustParse("0195df03-b401-7000-8000-000000008030"),
		Kind:    domainexpense.KindExpense,
		GroupID: groupID,
		Payers:  []domainexpense.Payer{{Person: alex, PaidMinor: 100}},
		Shares:  []domainexpense.Share{{Person: sam, OwedMinor: 100}},
	}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
	var gotActivity domainactivity.NewActivity
	repository.EXPECT().SetExpenseDeleted(mock.Anything, mock.MatchedBy(func(input domainexpense.Deletion) bool {
		return input.ExpenseID == existing.ID && input.Deleted && !input.DeletedAt.IsZero()
	}), mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.Deletion, record domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotActivity = record
			return existing, nil
		})

	_, err := service.DeleteExpense(context.Background(), expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: existing.ID})
	require.NoError(t, err)
	require.Equal(t, domainactivity.KindExpenseDeleted, gotActivity.Kind)
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID}, gotActivity.Recipients)
}

func TestRestoreExpenseRejectsFormerMember(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	existing := domainexpense.Expense{
		ID:        uuid.MustParse("0195df03-b401-7000-8000-000000008031"),
		Kind:      domainexpense.KindExpense,
		GroupID:   groupID,
		Currency:  "USD",
		DeletedAt: date,
		Payers:    []domainexpense.Payer{{Person: alex, PaidMinor: 100}},
		Shares:    []domainexpense.Share{{Person: sam, OwedMinor: 100}},
	}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID}, nil)

	_, err := service.RestoreExpense(context.Background(), expenseservice.RestoreExpenseInput{Actor: alex, ExpenseID: existing.ID})
	require.ErrorIs(t, err, domainexpense.ErrPersonNotInGroup)
	var notInGroup *domainexpense.PersonNotInGroupError
	require.ErrorAs(t, err, &notInGroup)
	require.Equal(t, "Sam Chen", notInGroup.PersonName)
}

func TestRestoreExpenseRestoresGroupExpenseForCurrentMembers(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	existing := domainexpense.Expense{
		ID:        uuid.MustParse("0195df03-b401-7000-8000-000000008032"),
		Kind:      domainexpense.KindExpense,
		GroupID:   groupID,
		Currency:  "USD",
		DeletedAt: date,
		Payers:    []domainexpense.Payer{{Person: alex, PaidMinor: 100}},
		Shares:    []domainexpense.Share{{Person: sam, OwedMinor: 100}},
	}
	restored := existing
	restored.DeletedAt = time.Time{}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
	repository.EXPECT().SetExpenseDeleted(mock.Anything, mock.MatchedBy(func(input domainexpense.Deletion) bool {
		return input.ExpenseID == existing.ID && !input.Deleted
	}), mock.Anything).Return(restored, nil)

	got, err := service.RestoreExpense(context.Background(), expenseservice.RestoreExpenseInput{Actor: alex, ExpenseID: existing.ID})
	require.NoError(t, err)
	require.Equal(t, existing.ID, got.ID)
	require.False(t, got.Deleted())
}

func TestPreviewExpense(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	preview, err := service.PreviewExpense(context.Background(), expenseservice.PreviewExpenseInput{Actor: alex, Expense: equalSplitInput()})
	require.NoError(t, err)
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID}, sharePeople(preview.Expense.Shares))
	require.Equal(t, []int64{4210, 4210}, owedShares(preview.Expense.Shares))
	require.Equal(t, "Dinner at Lupa", preview.Expense.Description)
	require.Equal(t, int64(8420), preview.Expense.TotalMinor)

	broken := equalSplitInput()
	broken.TotalMinor = 9999
	_, err = service.PreviewExpense(context.Background(), expenseservice.PreviewExpenseInput{Actor: alex, Expense: broken})
	require.ErrorIs(t, err, domainexpense.ErrInvalidSplit)
	require.ErrorIs(t, err, domainsplit.ErrPayerTotal)
}

func TestPreviewExpenseRejectsPersonNotInGroup(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	input := equalSplitInput()
	input.Split.Participants = append(input.Split.Participants, domainexpense.Participant{PersonID: grandma.ID})
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam, grandma}, nil).Twice()
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil).Twice()

	_, previewErr := service.PreviewExpense(context.Background(), expenseservice.PreviewExpenseInput{Actor: alex, Expense: input})
	require.ErrorIs(t, previewErr, domainexpense.ErrPersonNotInGroup)

	_, createErr := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.ErrorIs(t, createErr, domainexpense.ErrPersonNotInGroup)
	require.EqualError(t, previewErr, createErr.Error())
}

func TestPreviewExpenseForUpdate(t *testing.T) {
	t.Parallel()

	existingID := uuid.MustParse("0195df03-b401-7000-8000-000000008120")
	deletedSam := sam
	deletedSam.DeletedAt = date

	tests := []struct {
		name     string
		existing domainexpense.Expense
		wantErr  error
	}{
		{
			name: "keeps a deleted person already on the expense",
			existing: domainexpense.Expense{
				ID:          existingID,
				Kind:        domainexpense.KindExpense,
				GroupID:     groupID,
				Description: "Dinner at Lupa",
				Category:    domaincategory.Dining,
				Currency:    "USD",
				TotalMinor:  8420,
				SplitMethod: domainsplit.MethodEqual,
				Date:        date,
				Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
				Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 4210}, {Person: sam, OwedMinor: 4210}},
				CreatedBy:   alex,
				CreatedAt:   date,
			},
		},
		{
			name: "refuses a payment",
			existing: domainexpense.Expense{
				ID:          existingID,
				Kind:        domainexpense.KindPayment,
				GroupID:     groupID,
				Description: "Settle up",
				Category:    domaincategory.Payment,
				Currency:    "USD",
				TotalMinor:  8420,
				SplitMethod: domainsplit.MethodExact,
				Date:        date,
				Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
				Shares:      []domainexpense.Share{{Person: sam, OwedMinor: 8420}},
			},
			wantErr: domainexpense.ErrNotExpense,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			repository := expenseservice.NewExpenseRepositoryMock(t)
			service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
			repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: alex.ID, ExpenseID: existingID, IncludeDeleted: true}).Return(tt.existing, nil)
			if tt.wantErr == nil {
				repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, deletedSam}, nil)
				repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
			}

			preview, err := service.PreviewExpense(context.Background(), expenseservice.PreviewExpenseInput{Actor: alex, ExpenseID: existingID, Expense: equalSplitInput()})
			if tt.wantErr != nil {
				require.ErrorIs(t, err, tt.wantErr)
				return
			}
			require.NoError(t, err)
			require.Equal(t, existingID, preview.Expense.ID)
			require.Equal(t, []int64{4210, 4210}, owedShares(preview.Expense.Shares))
		})
	}
}

func TestCreatePayment(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	recorder := newRecorder(t)
	recorder.EXPECT().SettleUpRecorded(mock.Anything, alex.ID.String()).Once()
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})

	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotExpense domainexpense.Expense
	var gotActivity domainactivity.NewActivity
	repository.EXPECT().CreateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.Expense, _ *domainexpense.ScheduleInput, record domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotExpense = input
			gotActivity = record
			return input, nil
		})

	_, err := service.CreatePayment(context.Background(), expenseservice.CreatePaymentInput{
		Actor: alex,
		Payment: domainexpense.PaymentInput{
			GroupID:      groupID,
			FromPersonID: alex.ID,
			ToPersonID:   sam.ID,
			Currency:     "USD",
			AmountMinor:  4210,
			Date:         date,
			Notes:        "Lisbon",
		},
	})
	require.NoError(t, err)
	require.Equal(t, domainexpense.KindPayment, gotExpense.Kind)
	require.Equal(t, domaincategory.Payment, gotExpense.Category)
	require.Equal(t, domainsplit.MethodExact, gotExpense.SplitMethod)
	require.Equal(t, domainexpense.PaymentDescription, gotExpense.Description)
	require.Equal(t, []int64{4210}, owedShares(gotExpense.Shares))
	require.Equal(t, sam.ID, gotExpense.Shares[0].Person.ID)
	require.Equal(t, alex.ID, gotExpense.Payers[0].Person.ID)
	require.Equal(t, domainactivity.KindPaymentRecorded, gotActivity.Kind)
}

func TestUpdatePaymentRejectsExpense(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	existing := domainexpense.Expense{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008040"), Kind: domainexpense.KindExpense}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)

	_, err := service.UpdatePayment(context.Background(), expenseservice.UpdatePaymentInput{
		Actor:     alex,
		ExpenseID: existing.ID,
		Payment:   domainexpense.PaymentInput{FromPersonID: alex.ID, ToPersonID: sam.ID, Currency: "USD", AmountMinor: 100, Date: date},
	})
	require.ErrorIs(t, err, domainexpense.ErrNotPayment)
}

func TestAddComment(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	existing := domainexpense.Expense{
		ID:      uuid.MustParse("0195df03-b401-7000-8000-000000008050"),
		GroupID: groupID,
		Payers:  []domainexpense.Payer{{Person: alex, PaidMinor: 100}},
		Shares:  []domainexpense.Share{{Person: sam, OwedMinor: 100}},
	}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotInput domainexpense.NewComment
	var gotActivity domainactivity.NewActivity
	repository.EXPECT().CreateComment(mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.NewComment, record domainactivity.NewActivity) (domainexpense.Comment, error) {
			gotInput = input
			gotActivity = record
			return domainexpense.Comment{ID: input.ID, ExpenseID: input.ExpenseID, Author: alex, Body: input.Body, CreatedAt: input.CreatedAt}, nil
		})

	ctx, changes := moderation.Track(context.Background(), nil)
	comment, err := service.AddComment(ctx, expenseservice.AddCommentInput{
		Actor:     alex,
		ExpenseID: existing.ID,
		Body:      "  SHIT, I paid the tip!  ",
	})
	require.NoError(t, err)
	require.Equal(t, "****, I paid the tip!", comment.Body)
	require.Equal(t, "****, I paid the tip!", gotInput.Body)
	require.Equal(t, domainactivity.KindCommentAdded, gotActivity.Kind)
	require.Equal(t, "****, I paid the tip!", gotActivity.Payload.CommentBody)
	require.Equal(t, "comment", changes.Fields())
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID}, gotActivity.Recipients)

	owed := int64(100)
	push := domainpush.Decide(domainpush.Batch{
		UserID:      sam.ID,
		Preferences: domainpush.Preferences{Comments: true},
		Rows: []domainpush.PendingRow{{
			ActivityID: gotActivity.ID,
			Kind:       gotActivity.Kind,
			ActorID:    alex.ID,
			ActorName:  alex.Name,
			Expense:    domainpush.ExpenseContext{ID: existing.ID, OwedMinor: &owed},
			Payload:    gotActivity.Payload,
			CreatedAt:  gotActivity.CreatedAt,
		}},
	}, gotActivity.CreatedAt)
	require.Equal(t, alex.Name+": ****, I paid the tip!", push.Body)
}

func TestAddCommentRejectsBlankBody(t *testing.T) {
	t.Parallel()

	service := expenseservice.NewExpenseService(expenseservice.NewExpenseRepositoryMock(t), expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	_, err := service.AddComment(context.Background(), expenseservice.AddCommentInput{Actor: alex, ExpenseID: uuid.MustParse("0195df03-b401-7000-8000-000000008051"), Body: "   "})
	require.ErrorIs(t, err, domainexpense.ErrInvalidComment)
}

func TestDeleteCommentRequiresAuthor(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008060")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID}, nil)
	repository.EXPECT().GetComment(mock.Anything, expenseID, mock.Anything).Return(domainexpense.Comment{Author: sam}, nil)

	err := service.DeleteComment(context.Background(), expenseservice.DeleteCommentInput{
		Actor:     alex,
		ExpenseID: expenseID,
		CommentID: uuid.MustParse("0195df03-b401-7000-8000-000000008061"),
	})
	require.ErrorIs(t, err, domainexpense.ErrCommentNotAuthor)
}

func TestSetReceipt(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	receipts := expenseservice.NewReceiptStoreMock(t)
	service := expenseservice.NewExpenseService(repository, receipts, nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008070")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID, ReceiptPath: "old.png"}, nil)
	receipts.EXPECT().Save(mock.Anything, receiptstore.SaveInput{ExpenseID: expenseID, Data: []byte("png")}).
		Return(receiptstore.Saved{Path: expenseID.String() + "-new.png", ContentType: "image/png"}, nil)
	repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.MatchedBy(func(input domainexpense.ReceiptUpdate) bool {
		return input.ExpenseID == expenseID && input.Path == expenseID.String()+"-new.png" && input.ContentType == "image/png"
	})).Return(domainexpense.Expense{ID: expenseID, ReceiptPath: expenseID.String() + "-new.png"}, nil)
	receipts.EXPECT().Delete(mock.Anything, "old.png").Return(nil)

	updated, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("png")})
	require.NoError(t, err)
	require.True(t, updated.HasReceipt())
}

func TestSetReceiptKeepsPreviousFileWhenTheUpdateFails(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	receipts := receiptstore.NewReceiptStore(dir)
	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, receipts, nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008072")
	previousPath := expenseID.String() + "-previous.png"
	png := append([]byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a}, bytes.Repeat([]byte{0x00}, 32)...)
	require.NoError(t, os.WriteFile(filepath.Join(dir, previousPath), png, 0o640))

	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).
		Return(domainexpense.Expense{ID: expenseID, ReceiptPath: previousPath, ReceiptContentType: "image/png"}, nil)
	repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.Anything).Return(domainexpense.Expense{}, errors.New("database is down"))

	_, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: png})
	require.ErrorContains(t, err, "database is down")

	kept, readErr := os.ReadFile(filepath.Join(dir, previousPath))
	require.NoError(t, readErr)
	require.Equal(t, png, kept)

	entries, readErr := os.ReadDir(dir)
	require.NoError(t, readErr)
	require.Len(t, entries, 1)
}

func TestSetReceiptRejectsUnsupportedFile(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	receipts := expenseservice.NewReceiptStoreMock(t)
	service := expenseservice.NewExpenseService(repository, receipts, nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008071")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID}, nil)
	receipts.EXPECT().Save(mock.Anything, mock.Anything).Return(receiptstore.Saved{}, receiptstore.ErrUnsupportedContentType)

	_, err := service.SetReceipt(context.Background(), expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("exe")})
	require.ErrorIs(t, err, domainexpense.ErrReceiptUnsupported)
}

func TestDeleteReceiptRemovesFile(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	receipts := expenseservice.NewReceiptStoreMock(t)
	service := expenseservice.NewExpenseService(repository, receipts, nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008080")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{ID: expenseID, ReceiptPath: "receipt.png", ReceiptContentType: "image/png"}, nil)
	repository.EXPECT().SetExpenseReceipt(mock.Anything, mock.MatchedBy(func(input domainexpense.ReceiptUpdate) bool {
		return input.ExpenseID == expenseID && input.Path == ""
	})).Return(domainexpense.Expense{ID: expenseID}, nil)
	receipts.EXPECT().Delete(mock.Anything, "receipt.png").Return(nil)

	updated, err := service.DeleteReceipt(context.Background(), expenseservice.DeleteReceiptInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.False(t, updated.HasReceipt())
}

func TestListExpensesLimits(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		limit int
		want  int
	}{
		{name: "default", limit: 0, want: 50},
		{name: "kept", limit: 25, want: 25},
		{name: "capped", limit: 500, want: 200},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			repository := expenseservice.NewExpenseRepositoryMock(t)
			service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
			repository.EXPECT().ListExpenses(mock.Anything, mock.MatchedBy(func(query domainexpense.ListQuery) bool {
				return query.ActorUserID == alex.ID && query.Limit == tt.want
			})).Return(domainexpense.Page{Expenses: []domainexpense.Expense{}}, nil)

			_, err := service.ListExpenses(context.Background(), expenseservice.ListExpensesInput{
				Actor: alex,
				Query: domainexpense.ListQuery{Limit: tt.limit},
			})
			require.NoError(t, err)
		})
	}
}

func TestUpdateExpenseChangesRepeat(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	existing := domainexpense.Expense{
		ID:          uuid.MustParse("0195df03-b401-7000-8000-000000008090"),
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Rent",
		Currency:    "USD",
		TotalMinor:  1000,
		SplitMethod: domainsplit.MethodEqual,
		Date:        date,
		Repeat:      domainexpense.RepeatMonthly,
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 1000}},
		Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 1000}},
		CreatedBy:   alex,
		UpdatedBy:   alex,
	}
	repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: alex.ID, ExpenseID: existing.ID, IncludeDeleted: true}).Return(existing, nil).Once()
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID}, nil)
	var gotRepeat domainexpense.Repeat
	repository.EXPECT().UpdateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, input domainexpense.Expense, _ *time.Time, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotRepeat = input.Repeat
			return input, nil
		})

	input := equalSplitInput()
	input.GroupID = groupID
	input.Payers = []domainexpense.Payer{{Person: alex, PaidMinor: 1000}}
	input.TotalMinor = 1000
	input.Split = domainexpense.SplitInput{Method: domainsplit.MethodEqual, Participants: []domainexpense.Participant{{PersonID: alex.ID}}}
	input.Repeat = domainexpense.RepeatWeekly
	updated, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{Actor: alex, ExpenseID: existing.ID, Expense: input})
	require.NoError(t, err)
	require.Equal(t, domainexpense.RepeatWeekly, gotRepeat)
	require.Equal(t, domainexpense.RepeatWeekly, updated.Repeat)
}

func owedShares(shares []domainexpense.Share) []int64 {
	out := make([]int64, 0, len(shares))
	for _, share := range shares {
		out = append(out, share.OwedMinor)
	}

	return out
}

func sharePeople(shares []domainexpense.Share) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(shares))
	for _, share := range shares {
		out = append(out, share.Person.ID)
	}
	slices.SortFunc(out, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})

	return out
}

func deletedExpense(id uuid.UUID) domainexpense.Expense {
	return domainexpense.Expense{
		ID:                 id,
		Kind:               domainexpense.KindExpense,
		GroupID:            groupID,
		Description:        "Dinner at Lupa",
		Category:           domaincategory.Dining,
		Currency:           "USD",
		TotalMinor:         8420,
		SplitMethod:        domainsplit.MethodEqual,
		Date:               date,
		Payers:             []domainexpense.Payer{{Person: alex, PaidMinor: 8420}},
		Shares:             []domainexpense.Share{{Person: alex, OwedMinor: 4210}, {Person: sam, OwedMinor: 4210}},
		ReceiptPath:        "receipt.png",
		ReceiptContentType: "image/png",
		CreatedBy:          alex,
		UpdatedBy:          alex,
		CreatedAt:          date,
		UpdatedAt:          date.Add(time.Hour),
		DeletedAt:          date.Add(time.Hour),
	}
}

func TestGetExpenseReturnsDeletedExpense(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008090")
	deleted := deletedExpense(expenseID)
	repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: alex.ID, ExpenseID: expenseID, IncludeDeleted: true}).Return(deleted, nil)

	found, err := service.GetExpense(context.Background(), expenseservice.GetExpenseInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.True(t, found.Deleted())
	require.Equal(t, deleted, found)
}

func TestDeletedExpenseStaysReadable(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	receipts := expenseservice.NewReceiptStoreMock(t)
	service := expenseservice.NewExpenseService(repository, receipts, nil, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008091")
	deleted := deletedExpense(expenseID)
	repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: alex.ID, ExpenseID: expenseID, IncludeDeleted: true}).Return(deleted, nil).Twice()
	comment := domainexpense.Comment{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008092"), ExpenseID: expenseID, Author: sam, Body: "still here"}
	repository.EXPECT().ListComments(mock.Anything, alex.ID, expenseID).Return([]domainexpense.Comment{comment}, nil)
	receipts.EXPECT().Open(mock.Anything, "receipt.png").Return(io.NopCloser(strings.NewReader("png")), nil)

	comments, err := service.ListComments(context.Background(), expenseservice.ListCommentsInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.Equal(t, []domainexpense.Comment{comment}, comments)

	file, err := service.OpenReceipt(context.Background(), expenseservice.OpenReceiptInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.Equal(t, "image/png", file.ContentType)
	data, readErr := io.ReadAll(file.Reader)
	require.NoError(t, readErr)
	require.Equal(t, "png", string(data))
}

func TestMutationsRejectDeletedExpense(t *testing.T) {
	t.Parallel()

	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008093")
	commentID := uuid.MustParse("0195df03-b401-7000-8000-000000008094")
	tests := []struct {
		name string
		call func(context.Context, *expenseservice.ExpenseServiceImpl) error
	}{
		{
			name: "update",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				_, err := service.UpdateExpense(ctx, expenseservice.UpdateExpenseInput{Actor: alex, ExpenseID: expenseID, Expense: equalSplitInput()})
				return err
			},
		},
		{
			name: "delete",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				_, err := service.DeleteExpense(ctx, expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: expenseID})
				return err
			},
		},
		{
			name: "update payment",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				_, err := service.UpdatePayment(ctx, expenseservice.UpdatePaymentInput{Actor: alex, ExpenseID: expenseID, Payment: domainexpense.PaymentInput{}})
				return err
			},
		},
		{
			name: "add comment",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				_, err := service.AddComment(ctx, expenseservice.AddCommentInput{Actor: alex, ExpenseID: expenseID, Body: "hello"})
				return err
			},
		},
		{
			name: "delete comment",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				return service.DeleteComment(ctx, expenseservice.DeleteCommentInput{Actor: alex, ExpenseID: expenseID, CommentID: commentID})
			},
		},
		{
			name: "set receipt",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				_, err := service.SetReceipt(ctx, expenseservice.SetReceiptInput{Actor: alex, ExpenseID: expenseID, Data: []byte("png")})
				return err
			},
		},
		{
			name: "delete receipt",
			call: func(ctx context.Context, service *expenseservice.ExpenseServiceImpl) error {
				_, err := service.DeleteReceipt(ctx, expenseservice.DeleteReceiptInput{Actor: alex, ExpenseID: expenseID})
				return err
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			repository := expenseservice.NewExpenseRepositoryMock(t)
			service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
			repository.EXPECT().GetExpense(mock.Anything, domainexpense.GetInput{ActorUserID: alex.ID, ExpenseID: expenseID, IncludeDeleted: true}).Return(deletedExpense(expenseID), nil)

			require.ErrorIs(t, tt.call(context.Background(), service), domainexpense.ErrExpenseDeleted)
		})
	}
}

func TestGetExpenseConvertsIntoTheDefaultCurrency(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	gateway := expenseservice.NewFXGatewayMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), gateway, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008101")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{
		ID:            expenseID,
		Kind:          domainexpense.KindExpense,
		Currency:      domainmoney.Currency("EUR"),
		TotalMinor:    1000,
		MyEffectMinor: 600,
		Shares: []domainexpense.Share{
			{Person: alex, OwedMinor: 400},
			{Person: sam, OwedMinor: 600},
		},
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, domainmoney.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[domainmoney.Currency]string{"USD": "1.1"},
	}, nil).Once()

	found, err := service.GetExpense(context.Background(), expenseservice.GetExpenseInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.Equal(t, &domainexpense.Converted{
		Currency: "USD", TotalMinor: 1100, MyShareMinor: 440, MyEffectMinor: 660, RatesDate: "2026-11-19",
	}, found.Converted)
}

func TestGetExpenseLeavesDefaultCurrencyExpensesUnconverted(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	gateway := expenseservice.NewFXGatewayMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), gateway, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008102")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{
		ID: expenseID, Kind: domainexpense.KindExpense, Currency: "USD", TotalMinor: 1000,
	}, nil)

	found, err := service.GetExpense(context.Background(), expenseservice.GetExpenseInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.Nil(t, found.Converted)
}

func TestGetExpenseKeepsTheExpenseWhenRatesFail(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	gateway := expenseservice.NewFXGatewayMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), gateway, newRecorder(t), allowBlockChecker{})
	expenseID := uuid.MustParse("0195df03-b401-7000-8000-000000008103")
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(domainexpense.Expense{
		ID: expenseID, Kind: domainexpense.KindExpense, Currency: "EUR", TotalMinor: 1000,
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, domainmoney.Currency("EUR")).Return(domainfx.Rates{}, domainfx.ErrRatesUnavailable)

	found, err := service.GetExpense(context.Background(), expenseservice.GetExpenseInput{Actor: alex, ExpenseID: expenseID})
	require.NoError(t, err)
	require.Nil(t, found.Converted)
}

func TestListExpensesConvertsWithOneRateFetch(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	gateway := expenseservice.NewFXGatewayMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), gateway, newRecorder(t), allowBlockChecker{})
	repository.EXPECT().ListExpenses(mock.Anything, mock.Anything).Return(domainexpense.Page{Expenses: []domainexpense.Expense{
		{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008111"), Currency: "EUR", TotalMinor: 1000, Shares: []domainexpense.Share{{Person: alex, OwedMinor: 400}}},
		{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008112"), Currency: "EUR", TotalMinor: 2000, Shares: []domainexpense.Share{{Person: alex, OwedMinor: 500}}},
		{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008113"), Currency: "USD", TotalMinor: 500},
	}}, nil)
	gateway.EXPECT().GetRates(mock.Anything, domainmoney.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[domainmoney.Currency]string{"USD": "1.1"},
	}, nil).Once()

	page, err := service.ListExpenses(context.Background(), expenseservice.ListExpensesInput{Actor: alex})
	require.NoError(t, err)
	require.Len(t, page.Expenses, 3)
	require.Equal(t, int64(1100), page.Expenses[0].Converted.TotalMinor)
	require.Equal(t, int64(440), page.Expenses[0].Converted.MyShareMinor)
	require.Equal(t, int64(2200), page.Expenses[1].Converted.TotalMinor)
	require.Equal(t, int64(550), page.Expenses[1].Converted.MyShareMinor)
	require.Nil(t, page.Expenses[2].Converted)
}

func TestConversionLegsAreNotEditableAsExpenses(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	leg := domainexpense.Expense{
		ID:           uuid.MustParse("0195df03-b401-7000-8000-000000008060"),
		GroupID:      groupID,
		Kind:         domainexpense.KindConversion,
		ConversionID: uuid.MustParse("0195df03-b401-7000-8000-000000008061"),
		Payers:       []domainexpense.Payer{{Person: alex, PaidMinor: 500}},
		Shares:       []domainexpense.Share{{Person: sam, OwedMinor: 500}},
	}
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(leg, nil).Times(3)

	_, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{Actor: alex, ExpenseID: leg.ID})
	require.ErrorIs(t, err, domainexpense.ErrConversionLeg)
	_, err = service.DeleteExpense(context.Background(), expenseservice.DeleteExpenseInput{Actor: alex, ExpenseID: leg.ID})
	require.ErrorIs(t, err, domainexpense.ErrConversionLeg)
	_, err = service.RestoreExpense(context.Background(), expenseservice.RestoreExpenseInput{Actor: alex, ExpenseID: leg.ID})
	require.ErrorIs(t, err, domainexpense.ErrConversionLeg)
}

func itemizedGroupInput() domainexpense.Input {
	return domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  5420,
		Date:        date,
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 5420}},
		Split: domainexpense.SplitInput{
			Method: domainsplit.MethodItemized,
			Items: []domainexpense.ItemInput{
				{Name: "Pasta", AmountMinor: 2400, PersonIDs: []uuid.UUID{sam.ID}},
				{Name: "Wine", AmountMinor: 1200},
				{Name: "Dessert", AmountMinor: 1200},
			},
			ExtrasMinor: 620,
		},
	}
}

func claimedLineExpense(itemID uuid.UUID, claimedBy domainuser.User) domainexpense.Expense {
	return domainexpense.Expense{
		ID:          uuid.MustParse("0195df03-b401-7000-8000-000000008201"),
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: "Dinner at Lupa",
		Category:    domaincategory.Dining,
		Currency:    "USD",
		TotalMinor:  5420,
		SplitMethod: domainsplit.MethodItemized,
		ExtrasMinor: 620,
		Date:        date,
		Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 5420}},
		Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 2710}, {Person: sam, OwedMinor: 2710}},
		Items: []domainexpense.Item{
			{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008202"), Name: "Pasta", AmountMinor: 2400, People: []domainuser.User{sam}},
			{ID: itemID, Name: "Wine", AmountMinor: 1200, People: []domainuser.User{claimedBy}},
			{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008203"), Name: "Dessert", AmountMinor: 1200},
		},
		CreatedBy: alex,
		UpdatedBy: alex,
		CreatedAt: date,
		UpdatedAt: date,
	}
}

func TestCreateExpenseDirectRefusesUnclaimedLine(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	input := itemizedGroupInput()
	input.GroupID = uuid.Nil
	input.Split.Items[1].PersonIDs = nil

	_, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.ErrorIs(t, err, domainexpense.ErrInvalidSplit)
	require.EqualError(t, err, "split: item \"Wine\" has no people")
}

func TestCreateExpenseRepeatingRefusesUnclaimedLine(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})

	input := itemizedGroupInput()
	input.Repeat = domainexpense.RepeatWeekly

	_, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: input})
	require.ErrorIs(t, err, domainexpense.ErrUnclaimedRepeat)
	require.EqualError(t, err, "a repeating expense cannot have unclaimed lines")
}

func TestCreateExpenseAllowsUnclaimedLineInGroup(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	recorder := newRecorder(t)
	recorder.EXPECT().ExpenseAdded(mock.Anything, alex.ID.String(), domainanalytics.ExpenseAddedProperties{InGroup: true, SplitMethod: "itemized"}).Once()
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, recorder, allowBlockChecker{})
	repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotExpense domainexpense.Expense
	repository.EXPECT().CreateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(_ context.Context, input domainexpense.Expense, _ *domainexpense.ScheduleInput, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotExpense = input
			return input, nil
		})

	created, err := service.CreateExpense(context.Background(), expenseservice.CreateExpenseInput{Actor: alex, Expense: itemizedGroupInput()})
	require.NoError(t, err)
	require.Len(t, created.Items, 3)
	require.Empty(t, created.Items[1].People)
	require.Equal(t, []int64{2710, 2710}, owedShares(gotExpense.Shares))
}

func TestUpdateExpenseItemIDs(t *testing.T) {
	t.Parallel()

	existing := claimedLineExpense(uuid.MustParse("0195df03-b401-7000-8000-000000008204"), sam)
	existing.Repeat = domainexpense.RepeatNone
	pastaID := existing.Items[0].ID
	wineID := existing.Items[1].ID
	dessertID := existing.Items[2].ID
	unknownID := uuid.MustParse("0195df03-b401-7000-8000-000000008299")

	tests := []struct {
		name    string
		ids     []uuid.UUID
		wantIDs []uuid.UUID
		wantErr string
	}{
		{
			name:    "the ids of this expense are kept",
			ids:     []uuid.UUID{pastaID, wineID, dessertID},
			wantIDs: []uuid.UUID{pastaID, wineID, dessertID},
		},
		{
			name:    "an id that is not on this expense is refused",
			ids:     []uuid.UUID{pastaID, unknownID, dessertID},
			wantErr: "item " + unknownID.String() + " is not on this expense",
		},
		{
			name:    "one id on two lines is refused",
			ids:     []uuid.UUID{pastaID, wineID, wineID},
			wantErr: "item " + wineID.String() + " appears twice",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			repository := expenseservice.NewExpenseRepositoryMock(t)
			service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
			repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
			repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return([]domainuser.User{alex, sam}, nil)
			repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

			input := itemizedGroupInput()
			for index := range input.Split.Items {
				input.Split.Items[index].ID = test.ids[index]
			}

			var gotExpense domainexpense.Expense
			if test.wantErr == "" {
				repository.EXPECT().UpdateExpense(mock.Anything, mock.Anything, mock.Anything, mock.Anything).
					RunAndReturn(func(_ context.Context, input domainexpense.Expense, _ *time.Time, _ domainactivity.NewActivity) (domainexpense.Expense, error) {
						gotExpense = input
						return input, nil
					})
			}

			_, err := service.UpdateExpense(context.Background(), expenseservice.UpdateExpenseInput{
				Actor:     alex,
				ExpenseID: existing.ID,
				Expense:   input,
			})
			if test.wantErr != "" {
				require.ErrorIs(t, err, domainexpense.ErrInvalidItem)
				require.EqualError(t, err, test.wantErr)
				return
			}
			require.NoError(t, err)
			require.Equal(t, test.wantIDs, itemIDs(gotExpense.Items))
		})
	}
}

func TestSetItemClaimRecordsTheClaim(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	wineID := uuid.MustParse("0195df03-b401-7000-8000-000000008204")
	existing := claimedLineExpense(wineID, domainuser.User{})
	existing.Items[1].People = nil
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListPeopleByIDs(mock.Anything, []uuid.UUID{sam.ID}).Return([]domainuser.User{sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotClaim domainexpense.ItemClaim
	var gotActivity domainactivity.NewActivity
	claimed := claimedLineExpense(wineID, sam)
	repository.EXPECT().SetItemClaim(mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(_ context.Context, input domainexpense.ItemClaim, record domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotClaim = input
			gotActivity = record
			return claimed, nil
		})

	returned, err := service.SetItemClaim(context.Background(), expenseservice.ClaimItemInput{
		Actor:     alex,
		ViaAgent:  true,
		ExpenseID: existing.ID,
		ItemID:    wineID,
		PersonID:  sam.ID,
		Claim:     true,
	})
	require.NoError(t, err)
	require.Equal(t, claimed, returned)
	require.Equal(t, wineID, gotClaim.ItemID)
	require.Equal(t, sam.ID, gotClaim.PersonID)
	require.True(t, gotClaim.Claim)
	require.Equal(t, domainactivity.KindItemClaimed, gotActivity.Kind)
	require.True(t, gotActivity.ViaAgent)
	require.Equal(t, "Wine", gotActivity.Payload.ItemName)
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID}, gotActivity.Recipients)
}

func TestSetItemUnclaimRecordsTheUnclaim(t *testing.T) {
	t.Parallel()

	repository := expenseservice.NewExpenseRepositoryMock(t)
	service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
	wineID := uuid.MustParse("0195df03-b401-7000-8000-000000008204")
	existing := claimedLineExpense(wineID, sam)
	repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	repository.EXPECT().ListPeopleByIDs(mock.Anything, []uuid.UUID{sam.ID}).Return([]domainuser.User{sam}, nil)
	repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)

	var gotActivity domainactivity.NewActivity
	unclaimed := claimedLineExpense(wineID, domainuser.User{})
	unclaimed.Items[1].People = nil
	repository.EXPECT().SetItemClaim(mock.Anything, mock.MatchedBy(func(input domainexpense.ItemClaim) bool {
		return !input.Claim
	}), mock.Anything).
		RunAndReturn(func(_ context.Context, _ domainexpense.ItemClaim, record domainactivity.NewActivity) (domainexpense.Expense, error) {
			gotActivity = record
			return unclaimed, nil
		})

	returned, err := service.SetItemClaim(context.Background(), expenseservice.ClaimItemInput{
		Actor:     alex,
		ExpenseID: existing.ID,
		ItemID:    wineID,
		PersonID:  sam.ID,
		Claim:     false,
	})
	require.NoError(t, err)
	if diff := cmp.Diff(unclaimed, returned); diff != "" {
		t.Errorf("unclaimed expense mismatch (-want +got):\n%s", diff)
	}
	require.Equal(t, domainactivity.KindItemUnclaimed, gotActivity.Kind)
	require.Equal(t, "Wine", gotActivity.Payload.ItemName)
	require.Equal(t, []uuid.UUID{alex.ID, sam.ID}, gotActivity.Recipients)
}

func TestSetItemClaimRefusals(t *testing.T) {
	t.Parallel()

	wineID := uuid.MustParse("0195df03-b401-7000-8000-000000008204")

	tests := []struct {
		name        string
		expense     func() domainexpense.Expense
		input       expenseservice.ClaimItemInput
		listPeople  []domainuser.User
		wantErr     error
		wantMessage string
	}{
		{
			name: "a person who is not in the group",
			expense: func() domainexpense.Expense {
				existing := claimedLineExpense(wineID, domainuser.User{})
				existing.Items[1].People = nil
				return existing
			},
			input:       expenseservice.ClaimItemInput{ItemID: wineID, PersonID: grandma.ID, Claim: true},
			listPeople:  []domainuser.User{grandma},
			wantErr:     domainexpense.ErrPersonNotInGroup,
			wantMessage: "Grandma is not a current member of this group",
		},
		{
			name: "a payment",
			expense: func() domainexpense.Expense {
				existing := claimedLineExpense(wineID, sam)
				existing.Kind = domainexpense.KindPayment
				return existing
			},
			input:   expenseservice.ClaimItemInput{ItemID: wineID, Claim: true},
			wantErr: domainexpense.ErrExpenseNotFound,
		},
		{
			name: "an expense that is not an itemized group expense",
			expense: func() domainexpense.Expense {
				existing := claimedLineExpense(wineID, sam)
				existing.GroupID = uuid.Nil
				return existing
			},
			input:       expenseservice.ClaimItemInput{ItemID: wineID, PersonID: sam.ID, Claim: true},
			wantErr:     domainexpense.ErrClaimNotItemized,
			wantMessage: "only lines of an itemized group expense can be claimed",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			repository := expenseservice.NewExpenseRepositoryMock(t)
			service := expenseservice.NewExpenseService(repository, expenseservice.NewReceiptStoreMock(t), nil, newRecorder(t), allowBlockChecker{})
			existing := test.expense()
			repository.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
			if len(test.listPeople) > 0 {
				repository.EXPECT().ListPeopleByIDs(mock.Anything, mock.Anything).Return(test.listPeople, nil)
				repository.EXPECT().ListGroupMemberIDs(mock.Anything, groupID).Return([]uuid.UUID{alex.ID, sam.ID}, nil)
			}

			input := test.input
			input.Actor = alex
			input.ExpenseID = existing.ID
			_, err := service.SetItemClaim(context.Background(), input)
			require.ErrorIs(t, err, test.wantErr)
			if test.wantMessage != "" {
				require.EqualError(t, err, test.wantMessage)
			}
			repository.AssertNotCalled(t, "SetItemClaim", mock.Anything, mock.Anything, mock.Anything)
		})
	}
}

func itemIDs(items []domainexpense.Item) []uuid.UUID {
	out := make([]uuid.UUID, 0, len(items))
	for _, item := range items {
		out = append(out, item.ID)
	}

	return out
}
