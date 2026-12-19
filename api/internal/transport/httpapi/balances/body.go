package balances

import (
	"github.com/pl3lee/chipin/api/internal/domain/money"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
)

type MoneyBody struct {
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amount_minor"`
}

type CurrencyTotalBody struct {
	Currency      string `json:"currency"`
	OwedToMeMinor int64  `json:"owed_to_me_minor"`
	IOweMinor     int64  `json:"i_owe_minor"`
	NetMinor      int64  `json:"net_minor"`
}

type ConvertedTotalBody struct {
	Currency      string `json:"currency"`
	OwedToMeMinor int64  `json:"owed_to_me_minor"`
	IOweMinor     int64  `json:"i_owe_minor"`
	NetMinor      int64  `json:"net_minor"`
	RatesDate     string `json:"rates_date"`
}

// ConvertedBalancesBody is a row's balance in the viewer's default currency.
type ConvertedBalancesBody struct {
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amount_minor"`
	RatesDate   string `json:"rates_date"`
}

type FriendBalanceBody struct {
	Person    persontransport.Person `json:"person"`
	Balances  []MoneyBody            `json:"balances"`
	Converted *ConvertedBalancesBody `json:"converted,omitempty"`
	Groups    []GroupBalanceLineBody `json:"groups,omitempty"`
	Direct    []MoneyBody            `json:"direct,omitempty"`
}

type GroupBalanceBody struct {
	GroupID   string                 `json:"group_id"`
	Balances  []MoneyBody            `json:"balances"`
	Converted *ConvertedBalancesBody `json:"converted,omitempty"`
}

type BalancesResponseBody struct {
	Totals    []CurrencyTotalBody `json:"totals"`
	Converted *ConvertedTotalBody `json:"converted"`
	Friends   []FriendBalanceBody `json:"friends"`
	Groups    []GroupBalanceBody  `json:"groups"`
}

type MemberBalancesBody struct {
	Person    persontransport.Person `json:"person"`
	Balances  []MoneyBody            `json:"balances"`
	Converted *ConvertedBalancesBody `json:"converted,omitempty"`
}

type DebtBody struct {
	From        persontransport.Person `json:"from"`
	To          persontransport.Person `json:"to"`
	Currency    string                 `json:"currency"`
	AmountMinor int64                  `json:"amount_minor"`
}

type GroupBalancesResponseBody struct {
	Members    []MemberBalancesBody `json:"members"`
	Debts      []DebtBody           `json:"debts"`
	Simplified bool                 `json:"simplified"`
}

type GroupBalanceLineBody struct {
	GroupID   string                 `json:"group_id"`
	GroupName string                 `json:"group_name"`
	Balances  []MoneyBody            `json:"balances"`
	Converted *ConvertedBalancesBody `json:"converted,omitempty"`
}

type FriendBalanceResponseBody struct {
	Person    persontransport.Person `json:"person"`
	Balances  []MoneyBody            `json:"balances"`
	Converted *ConvertedBalancesBody `json:"converted,omitempty"`
	Groups    []GroupBalanceLineBody `json:"groups"`
	Direct    []MoneyBody            `json:"direct"`
}

type SuggestionBody struct {
	From        persontransport.Person `json:"from"`
	To          persontransport.Person `json:"to"`
	Currency    string                 `json:"currency"`
	AmountMinor int64                  `json:"amount_minor"`
	GroupID     *string                `json:"group_id"`
}

type SettleUpResponseBody struct {
	Suggestions []SuggestionBody `json:"suggestions"`
}

func newConvertedBalances(converted *balanceservice.ConvertedBalances) *ConvertedBalancesBody {
	if converted == nil {
		return nil
	}

	return &ConvertedBalancesBody{
		Currency:    converted.Currency.String(),
		AmountMinor: converted.AmountMinor,
		RatesDate:   converted.RatesDate,
	}
}

func newMoneyBalances(balances []money.Money) []MoneyBody {
	bodies := make([]MoneyBody, 0, len(balances))
	for _, balance := range balances {
		bodies = append(bodies, MoneyBody{Currency: balance.Currency.String(), AmountMinor: balance.AmountMinor})
	}
	return bodies
}

func newBalancesResponseBody(output balanceservice.BalancesOutput) BalancesResponseBody {
	totals := make([]CurrencyTotalBody, 0, len(output.Totals))
	for _, total := range output.Totals {
		totals = append(totals, CurrencyTotalBody{
			Currency:      total.Currency.String(),
			OwedToMeMinor: total.OwedToMeMinor,
			IOweMinor:     total.IOweMinor,
			NetMinor:      total.NetMinor,
		})
	}

	var converted *ConvertedTotalBody
	if output.Converted != nil {
		converted = &ConvertedTotalBody{
			Currency:      output.Converted.Currency.String(),
			OwedToMeMinor: output.Converted.OwedToMeMinor,
			IOweMinor:     output.Converted.IOweMinor,
			NetMinor:      output.Converted.NetMinor,
			RatesDate:     output.Converted.RatesDate,
		}
	}

	friends := make([]FriendBalanceBody, 0, len(output.Friends))
	for _, friend := range output.Friends {
		friends = append(friends, FriendBalanceBody{
			Person:    persontransport.New(friend.Person),
			Balances:  newMoneyBalances(friend.Balances),
			Converted: newConvertedBalances(friend.Converted),
			Groups:    newGroupBalanceLineBodies(friend.Groups),
			Direct:    newMoneyBalances(friend.Direct),
		})
	}

	groups := make([]GroupBalanceBody, 0, len(output.Groups))
	for _, group := range output.Groups {
		groups = append(groups, GroupBalanceBody{
			GroupID:   group.GroupID.String(),
			Balances:  newMoneyBalances(group.Balances),
			Converted: newConvertedBalances(group.Converted),
		})
	}

	return BalancesResponseBody{
		Totals:    totals,
		Converted: converted,
		Friends:   friends,
		Groups:    groups,
	}
}

func newGroupBalancesResponseBody(output balanceservice.GroupBalancesOutput) GroupBalancesResponseBody {
	members := make([]MemberBalancesBody, 0, len(output.Members))
	for _, member := range output.Members {
		members = append(members, MemberBalancesBody{
			Person:    persontransport.New(member.Person),
			Balances:  newMoneyBalances(member.Balances),
			Converted: newConvertedBalances(member.Converted),
		})
	}
	debts := make([]DebtBody, 0, len(output.Debts))
	for _, debt := range output.Debts {
		debts = append(debts, DebtBody{
			From:        persontransport.New(debt.From),
			To:          persontransport.New(debt.To),
			Currency:    debt.Currency.String(),
			AmountMinor: debt.AmountMinor,
		})
	}

	return GroupBalancesResponseBody{Members: members, Debts: debts, Simplified: output.Simplified}
}

func newGroupBalanceLineBodies(lines []balanceservice.GroupBalanceLine) []GroupBalanceLineBody {
	bodies := make([]GroupBalanceLineBody, 0, len(lines))
	for _, group := range lines {
		bodies = append(bodies, GroupBalanceLineBody{
			GroupID:   group.GroupID.String(),
			GroupName: group.GroupName,
			Balances:  newMoneyBalances(group.Balances),
			Converted: newConvertedBalances(group.Converted),
		})
	}
	return bodies
}

func newFriendBalanceResponseBody(output balanceservice.FriendBalanceOutput) FriendBalanceResponseBody {
	groups := newGroupBalanceLineBodies(output.Groups)

	return FriendBalanceResponseBody{
		Person:    persontransport.New(output.Person),
		Balances:  newMoneyBalances(output.Balances),
		Converted: newConvertedBalances(output.Converted),
		Groups:    groups,
		Direct:    newMoneyBalances(output.Direct),
	}
}

func newSettleUpResponseBody(output balanceservice.SettleUpOutput) SettleUpResponseBody {
	suggestions := make([]SuggestionBody, 0, len(output.Suggestions))
	for _, suggestion := range output.Suggestions {
		var groupID *string
		if suggestion.GroupID != nil {
			formatted := suggestion.GroupID.String()
			groupID = &formatted
		}
		suggestions = append(suggestions, SuggestionBody{
			From:        persontransport.New(suggestion.From),
			To:          persontransport.New(suggestion.To),
			Currency:    suggestion.Currency.String(),
			AmountMinor: suggestion.AmountMinor,
			GroupID:     groupID,
		})
	}

	return SettleUpResponseBody{Suggestions: suggestions}
}
