package expense

import (
	"context"
	"io"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
)

type ExpenseRepository interface {
	CreateExpense(ctx context.Context, input domainexpense.Expense, schedule *domainexpense.ScheduleInput, record domainactivity.NewActivity) (domainexpense.Expense, error)
	UpdateExpense(ctx context.Context, input domainexpense.Expense, expectedUpdatedAt *time.Time, record domainactivity.NewActivity) (domainexpense.Expense, error)
	// Delete stops the template's active schedule at the deletion time;
	// restore reopens only the schedule that delete stopped.
	SetExpenseDeleted(ctx context.Context, input domainexpense.Deletion, record domainactivity.NewActivity) (domainexpense.Expense, error)
	SetItemClaim(ctx context.Context, input domainexpense.ItemClaim, record domainactivity.NewActivity) (domainexpense.Expense, error)
	SetItemClaims(ctx context.Context, input domainexpense.ItemClaim, records map[uuid.UUID]domainactivity.NewActivity) (domainexpense.Expense, error)
	ConfirmItemClaims(ctx context.Context, input domainexpense.GetInput) error
	SetExpenseReceipt(ctx context.Context, input domainexpense.ReceiptUpdate) (domainexpense.Expense, error)
	GetExpense(ctx context.Context, input domainexpense.GetInput) (domainexpense.Expense, error)
	ListExpenses(ctx context.Context, input domainexpense.ListQuery) (domainexpense.Page, error)
	ListGroupMemberIDs(ctx context.Context, groupID uuid.UUID) ([]uuid.UUID, error)
	ListPeopleByIDs(ctx context.Context, ids []uuid.UUID) ([]domainuser.User, error)
	ListComments(ctx context.Context, userID, expenseID uuid.UUID) ([]domainexpense.Comment, error)
	GetComment(ctx context.Context, expenseID uuid.UUID, commentID uuid.UUID) (domainexpense.Comment, error)
	CreateComment(ctx context.Context, input domainexpense.NewComment, record domainactivity.NewActivity) (domainexpense.Comment, error)
	DeleteComment(ctx context.Context, input domainexpense.CommentDeletion) error
}
type BlockChecker interface {
	BlockedPairsAmong(context.Context, []uuid.UUID) ([][2]uuid.UUID, error)
}

type FXGateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

type ReceiptStore interface {
	Save(ctx context.Context, input receiptstore.SaveInput) (receiptstore.Saved, error)
	Open(ctx context.Context, path string) (io.ReadCloser, error)
	Delete(ctx context.Context, path string) error
}
