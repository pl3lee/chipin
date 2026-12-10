package expenses

import (
	"context"

	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
)

type ExpenseService interface {
	CreateExpense(ctx context.Context, input expenseservice.CreateExpenseInput) (domainexpense.Expense, error)
	UpdateExpense(ctx context.Context, input expenseservice.UpdateExpenseInput) (domainexpense.Expense, error)
	GetExpense(ctx context.Context, input expenseservice.GetExpenseInput) (domainexpense.Expense, error)
	ListExpenses(ctx context.Context, input expenseservice.ListExpensesInput) (domainexpense.Page, error)
	DeleteExpense(ctx context.Context, input expenseservice.DeleteExpenseInput) (domainexpense.Expense, error)
	RestoreExpense(ctx context.Context, input expenseservice.RestoreExpenseInput) (domainexpense.Expense, error)
	PreviewExpense(ctx context.Context, input expenseservice.PreviewExpenseInput) (expenseservice.PreviewExpenseOutput, error)
	ListComments(ctx context.Context, input expenseservice.ListCommentsInput) ([]domainexpense.Comment, error)
	AddComment(ctx context.Context, input expenseservice.AddCommentInput) (domainexpense.Comment, error)
	DeleteComment(ctx context.Context, input expenseservice.DeleteCommentInput) error
	SetReceipt(ctx context.Context, input expenseservice.SetReceiptInput) (domainexpense.Expense, error)
	OpenReceipt(ctx context.Context, input expenseservice.OpenReceiptInput) (expenseservice.ReceiptFile, error)
	DeleteReceipt(ctx context.Context, input expenseservice.DeleteReceiptInput) (domainexpense.Expense, error)
	SetItemClaim(ctx context.Context, input expenseservice.ClaimItemInput) (domainexpense.Expense, error)
	ConfirmItemClaims(ctx context.Context, input expenseservice.GetExpenseInput) error
}
