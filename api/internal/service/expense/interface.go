package expense

import (
	"context"
	"io"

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
	UpdateExpense(ctx context.Context, input domainexpense.Expense, record domainactivity.NewActivity) (domainexpense.Expense, error)
	SetExpenseDeleted(ctx context.Context, input domainexpense.Deletion, record domainactivity.NewActivity) (domainexpense.Expense, error)
	SetItemClaim(ctx context.Context, input domainexpense.ItemClaim, record domainactivity.NewActivity) (domainexpense.Expense, error)
	SetItemClaims(ctx context.Context, input domainexpense.ItemClaim, records map[uuid.UUID]domainactivity.NewActivity) (domainexpense.Expense, error)
	ConfirmItemClaims(ctx context.Context, input domainexpense.GetInput) error
	SetExpenseReceipt(ctx context.Context, input domainexpense.ReceiptUpdate) (domainexpense.Expense, error)
	GetExpense(ctx context.Context, input domainexpense.GetInput) (domainexpense.Expense, error)
	ListExpenses(ctx context.Context, input domainexpense.ListQuery) (domainexpense.Page, error)
	ListGroupMemberIDs(ctx context.Context, groupID uuid.UUID) ([]uuid.UUID, error)
	ListPeopleByIDs(ctx context.Context, ids []uuid.UUID) ([]domainuser.User, error)
	ListComments(ctx context.Context, expenseID uuid.UUID) ([]domainexpense.Comment, error)
	GetComment(ctx context.Context, expenseID uuid.UUID, commentID uuid.UUID) (domainexpense.Comment, error)
	CreateComment(ctx context.Context, input domainexpense.NewComment, record domainactivity.NewActivity) (domainexpense.Comment, error)
	DeleteComment(ctx context.Context, input domainexpense.CommentDeletion) error
}

type ScheduleRepository interface {
	CreateSchedule(ctx context.Context, input domainexpense.ScheduleInput) (domainexpense.Schedule, error)
	GetActiveScheduleByTemplate(ctx context.Context, templateExpenseID uuid.UUID) (domainexpense.Schedule, error)
	StopSchedule(ctx context.Context, input domainexpense.ScheduleStop) (domainexpense.Schedule, error)
}

type FXGateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

type ReceiptStore interface {
	Save(ctx context.Context, input receiptstore.SaveInput) (receiptstore.Saved, error)
	Open(ctx context.Context, path string) (io.ReadCloser, error)
	Delete(ctx context.Context, path string) error
}
