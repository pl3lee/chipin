package mcp

import (
	"context"
	"fmt"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
)

type PaymentResult struct {
	Expense ExpenseView `json:"expense"`
}

type recordPaymentArgs struct {
	Group    string `json:"group,omitempty" jsonschema:"The group the payment settles up in, by id or exact name. Omit for a payment between friends."`
	From     string `json:"from,omitempty" jsonschema:"Who sent the money: an id, an exact name, an email, or me. Defaults to you."`
	To       string `json:"to" jsonschema:"Who received the money: an id, an exact name, an email, or me."`
	Amount   string `json:"amount" jsonschema:"How much was sent as a decimal string, for example \"30.00\"."`
	Currency string `json:"currency,omitempty" jsonschema:"ISO 4217 code such as EUR. Defaults to the group currency, else your own default currency."`
	Date     string `json:"date,omitempty" jsonschema:"The date as YYYY-MM-DD. Defaults to today."`
	Notes    string `json:"notes,omitempty" jsonschema:"Free-text notes, for example \"paid by bank transfer\"."`
}

func (t *toolset) recordPayment(ctx context.Context, c *call, in recordPaymentArgs) (*sdk.CallToolResult, PaymentResult, error) {
	group, currency, err := t.expenseScope(ctx, c, in.Group, in.Currency)
	if err != nil {
		return nil, PaymentResult{}, err
	}
	amount, err := parseAmount(in.Amount, currency)
	if err != nil {
		return nil, PaymentResult{}, err
	}
	date, err := parseDate(in.Date)
	if err != nil {
		return nil, PaymentResult{}, err
	}
	fromRef := strings.TrimSpace(in.From)
	if fromRef == "" {
		fromRef = MeAlias
	}
	from, err := c.resolver.person(ctx, fromRef)
	if err != nil {
		return nil, PaymentResult{}, err
	}
	to, err := c.resolver.person(ctx, in.To)
	if err != nil {
		return nil, PaymentResult{}, err
	}
	if from.ID == to.ID {
		return nil, PaymentResult{}, badArgErrorf("from and to are the same person: a payment moves money between two people")
	}
	payment := domainexpense.PaymentInput{
		GroupID:      group.ID,
		FromPersonID: from.ID,
		ToPersonID:   to.ID,
		Currency:     money.Currency(currency),
		AmountMinor:  amount,
		Date:         date,
		Notes:        in.Notes,
	}
	recorded, err := t.services.Payments.CreatePayment(ctx, expenseservice.CreatePaymentInput{
		Actor:    c.actor,
		ViaAgent: true,
		Payment:  payment,
	})
	if err != nil {
		return nil, PaymentResult{}, err
	}
	result := PaymentResult{Expense: newExpenseView(recorded)}
	text := fmt.Sprintf("Recorded payment: %s paid %s %s%s.", personLabel(from, c.actor.ID), personLabel(to, c.actor.ID), moneyAmount(amount, currency), groupPhrase(group.Name))

	return sentence(text), result, nil
}
