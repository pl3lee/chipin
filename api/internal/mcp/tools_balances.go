package mcp

import (
	"context"
	"fmt"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

type GetBalancesResult struct {
	Balances BalancesView `json:"balances"`
}

type ExplainBalanceResult struct {
	Balance FriendBalanceDetailView `json:"balance"`
}

type GetGroupBalancesResult struct {
	Balances GroupBalancesView `json:"balances"`
}

type getBalancesArgs struct{}

type explainBalanceArgs struct {
	Person string `json:"person" jsonschema:"The friend to explain: an id, an exact name, an email, or me."`
}

type getGroupBalancesArgs struct {
	Group string `json:"group" jsonschema:"The group id or exact name, for example \"Lisbon trip\"."`
}

type settleUpSuggestionsArgs struct {
	Group  string `json:"group,omitempty" jsonschema:"Only debts in this group, by id or exact name. Omit to cover direct debts and every group."`
	Person string `json:"person,omitempty" jsonschema:"Only debts with this person, by id, exact name, email, or me."`
}

func (t *toolset) getBalances(ctx context.Context, c *call, _ getBalancesArgs) (*sdk.CallToolResult, GetBalancesResult, error) {
	output, err := t.serviceBalances(ctx, c)
	if err != nil {
		return nil, GetBalancesResult{}, err
	}
	result := GetBalancesResult{Balances: output}

	return sentence(balancesSentence(output, c)), result, nil
}

func (t *toolset) serviceBalances(ctx context.Context, c *call) (BalancesView, error) {
	output, err := t.services.Balances.GetBalances(ctx, balanceservice.BalancesInput{
		Me:              c.actor.ID,
		DefaultCurrency: money.Currency(c.actor.NormalizedDefaultCurrency()),
	})
	if err != nil {
		return BalancesView{}, err
	}

	return newBalancesView(output), nil
}

func balancesSentence(view BalancesView, c *call) string {
	parts := make([]string, 0, len(view.Totals)+2)
	if len(view.Totals) == 0 {
		parts = append(parts, "You have no balance in any currency.")
	}
	for _, total := range view.Totals {
		parts = append(parts, fmt.Sprintf("In %s you are owed %s and you owe %s (net %s).", total.Currency, total.OwedToMe, total.IOwe, total.Net))
	}
	if view.Converted != nil {
		parts = append(parts, fmt.Sprintf("That is %s %s at rates from %s.", view.Converted.Net, view.Converted.Currency, view.Converted.RatesDate))
	}
	withBalance := make([]string, 0, len(view.Friends))
	for _, friend := range view.Friends {
		if len(friend.Balances) == 0 {
			continue
		}
		withBalance = append(withBalance, friend.Person.Name+" "+describeMoneyList(friend.Balances))
	}
	if len(withBalance) > 0 {
		parts = append(parts, "Friends: "+strings.Join(withBalance, ", ")+".")
	}

	return strings.Join(parts, " ")
}

func describeMoneyList(amounts []MoneyView) string {
	labels := make([]string, 0, len(amounts))
	for _, amount := range amounts {
		rendered := amount.Amount
		if !strings.HasPrefix(rendered, "-") {
			rendered = "+" + rendered
		}
		labels = append(labels, rendered+" "+amount.Currency)
	}

	return "(" + strings.Join(labels, ", ") + ")"
}

func (t *toolset) explainBalance(ctx context.Context, c *call, in explainBalanceArgs) (*sdk.CallToolResult, ExplainBalanceResult, error) {
	person, err := c.resolver.person(ctx, in.Person)
	if err != nil {
		return nil, ExplainBalanceResult{}, err
	}
	output, err := t.services.Balances.GetFriendBalance(ctx, balanceservice.FriendBalanceInput{
		Me:              c.actor.ID,
		Other:           person.ID,
		DefaultCurrency: money.Currency(c.actor.NormalizedDefaultCurrency()),
	})
	if err != nil {
		return nil, ExplainBalanceResult{}, err
	}
	view := newFriendBalanceDetailView(output)
	result := ExplainBalanceResult{Balance: view}
	parts := []string{fmt.Sprintf("With %s:", personLabel(output.Person, c.actor.ID))}
	if len(view.Balances) == 0 {
		parts = append(parts, "you are settled up.")
	} else {
		parts = append(parts, "net "+describeMoneyList(view.Balances)+".")
	}
	if len(view.Groups) > 0 {
		lines := make([]string, 0, len(view.Groups))
		for _, group := range view.Groups {
			lines = append(lines, group.GroupName+" "+describeMoneyList(group.Balances))
		}
		parts = append(parts, "Groups: "+strings.Join(lines, ", ")+".")
	}
	if len(view.Direct) > 0 {
		parts = append(parts, "Direct: "+describeMoneyList(view.Direct)+".")
	}

	return sentence(strings.Join(parts, " ")), result, nil
}

func (t *toolset) getGroupBalances(ctx context.Context, c *call, in getGroupBalancesArgs) (*sdk.CallToolResult, GetGroupBalancesResult, error) {
	group, err := c.resolver.group(ctx, in.Group)
	if err != nil {
		return nil, GetGroupBalancesResult{}, err
	}
	output, err := t.services.Balances.GetGroupBalances(ctx, balanceservice.GroupBalancesInput{
		GroupID:         group.ID,
		ViewerID:        c.actor.ID,
		DefaultCurrency: money.Currency(c.actor.NormalizedDefaultCurrency()),
	})
	if err != nil {
		return nil, GetGroupBalancesResult{}, err
	}
	view := newGroupBalancesView(output, group.ID.String(), group.Name)
	result := GetGroupBalancesResult{Balances: view}
	parts := []string{group.Name + ":"}
	if len(view.Members) == 0 {
		parts = append(parts, "no members.")
	} else {
		positions := make([]string, 0, len(view.Members))
		for _, member := range view.Members {
			position := member.Person.Name
			if len(member.Balances) == 0 {
				position += " settled"
			} else {
				position += " " + describeMoneyList(member.Balances)
			}
			positions = append(positions, position)
		}
		parts = append(parts, strings.Join(positions, ", ")+".")
	}
	if len(view.Debts) == 0 {
		parts = append(parts, "No debts to settle.")
	} else {
		debts := make([]string, 0, len(view.Debts))
		for _, debt := range view.Debts {
			debts = append(debts, fmt.Sprintf("%s owes %s %s %s", debt.From.Name, debt.To.Name, debt.Amount, debt.Currency))
		}
		parts = append(parts, strings.Join(debts, ", ")+".")
	}

	return sentence(strings.Join(parts, " ")), result, nil
}

func (t *toolset) settleUpSuggestions(ctx context.Context, c *call, in settleUpSuggestionsArgs) (*sdk.CallToolResult, SettleUpView, error) {
	query := balanceservice.SettleUpInput{Me: c.actor.ID}
	if trimmed := strings.TrimSpace(in.Group); trimmed != "" {
		group, err := c.resolver.group(ctx, trimmed)
		if err != nil {
			return nil, SettleUpView{}, err
		}
		query.GroupID = group.ID
	}
	if trimmed := strings.TrimSpace(in.Person); trimmed != "" {
		person, err := c.resolver.person(ctx, trimmed)
		if err != nil {
			return nil, SettleUpView{}, err
		}
		query.PersonID = person.ID
	}
	output, err := t.services.Balances.GetSettleUp(ctx, query)
	if err != nil {
		return nil, SettleUpView{}, err
	}
	view := newSettleUpView(output)
	result := view
	if len(view.Suggestions) == 0 {
		return sentence("Nothing to settle up: every balance is zero."), result, nil
	}
	phrases := make([]string, 0, len(view.Suggestions))
	for _, suggestion := range view.Suggestions {
		phrases = append(phrases, fmt.Sprintf("%s pays %s %s %s", personName(suggestion.From), personName(suggestion.To), suggestion.Amount, suggestion.Currency))
	}

	return sentence(fmt.Sprintf("%d %s: %s.", len(phrases), plural(len(phrases), "payment", "payments"), strings.Join(phrases, ", "))), result, nil
}

func personName(person PersonView) string {
	if person.Name == "" {
		return "unknown person"
	}

	return person.Name
}
