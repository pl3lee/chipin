// Package mcp implements the ChipIn MCP server: the tool catalogue agents use
// to operate ChipIn, the reference resolution behind the names and ids the
// tools accept, and the decimal amount conversion at the MCP edge.
package mcp

import (
	"context"

	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
)

type PeopleService interface {
	ListKnownPeople(ctx context.Context, input peopleservice.ListKnownPeopleInput) (peopleservice.ListKnownPeopleOutput, error)
	ListFriends(ctx context.Context, input peopleservice.ListFriendsInput) (peopleservice.ListFriendsOutput, error)
	AddFriend(ctx context.Context, input peopleservice.AddFriendInput) (peopleservice.AddFriendOutput, error)
}

type GroupService interface {
	ListGroups(ctx context.Context, input groupservice.ListGroupsInput) (groupservice.ListGroupsOutput, error)
	GetGroup(ctx context.Context, input groupservice.GetGroupInput) (groupservice.GetGroupOutput, error)
	CreateGroup(ctx context.Context, input groupservice.CreateGroupInput) (groupservice.CreateGroupOutput, error)
	AddMember(ctx context.Context, input groupservice.AddMemberInput) (groupservice.AddMemberOutput, error)
}

type BalanceService interface {
	GetBalances(ctx context.Context, input balanceservice.BalancesInput) (balanceservice.BalancesOutput, error)
	GetGroupBalances(ctx context.Context, input balanceservice.GroupBalancesInput) (balanceservice.GroupBalancesOutput, error)
	GetFriendBalance(ctx context.Context, input balanceservice.FriendBalanceInput) (balanceservice.FriendBalanceOutput, error)
	GetSettleUp(ctx context.Context, input balanceservice.SettleUpInput) (balanceservice.SettleUpOutput, error)
}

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
	SetItemClaim(ctx context.Context, input expenseservice.ClaimItemInput) (domainexpense.Expense, error)
}

type PaymentService interface {
	CreatePayment(ctx context.Context, input expenseservice.CreatePaymentInput) (domainexpense.Expense, error)
}

type ConversionService interface {
	Create(ctx context.Context, input conversionservice.Input) (conversionservice.Conversion, error)
}

type ActivityService interface {
	List(ctx context.Context, input activityservice.ListInput) (activityservice.ListOutput, error)
}

// Services are the services every tool calls. Tools never go through HTTP.
type Services struct {
	People      PeopleService
	Groups      GroupService
	Balances    BalanceService
	Expenses    ExpenseService
	Payments    PaymentService
	Conversions ConversionService
	Activity    ActivityService
}
