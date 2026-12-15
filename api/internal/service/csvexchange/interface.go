// Package csvexchange exports expenses as Splitwise CSV files and imports them
// back into a group, reconstructing each row as an expense or a payment.
package csvexchange

import (
	"context"

	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
)

// ExpenseRepository is the expense persistence the exchange needs: the
// visibility-aware list an export reads, and the write that commits the
// expenses and any new placeholders together.
type ExpenseRepository interface {
	ListExpenses(ctx context.Context, query domainexpense.ListQuery) (domainexpense.Page, error)
	ImportExpenses(ctx context.Context, inputs []domainexpense.Expense, record domainactivity.NewActivity, people domainexpense.ImportPeople) error
}

// GroupService reads the group's current members to validate a CSV mapping.
type GroupService interface {
	GetGroup(ctx context.Context, input groupservice.GetGroupInput) (groupservice.GetGroupOutput, error)
}
