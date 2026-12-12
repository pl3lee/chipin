package group

import (
	"context"
	"fmt"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

func (s *GroupServiceImpl) memberBalanceDetail(ctx context.Context, groupID uuid.UUID, callerID uuid.UUID, personID uuid.UUID, personName string) (string, error) {
	balances, err := s.balanceChecker.GetGroupBalances(ctx, balanceservice.GroupBalancesInput{
		GroupID:  groupID,
		ViewerID: callerID,
	})
	if err != nil {
		return "", fmt.Errorf("get group balances: %w", err)
	}

	var personBalances []money.Money
	for _, member := range balances.Members {
		if member.Person.ID == personID {
			personBalances = member.Balances
			break
		}
	}

	amount, hasAmount := largestBalance(personBalances)
	name := capitaliseFirst(personName)
	if personID == callerID {
		if !hasAmount {
			return "You still have a balance in this group. Settle up before leaving.", nil
		}
		if amount.AmountMinor > 0 {
			return fmt.Sprintf("You still have a balance in this group (you are owed %s). Settle up before leaving.", formatBalance(amount)), nil
		}

		return fmt.Sprintf("You still have a balance in this group (you owe %s). Settle up before leaving.", formatBalance(amount)), nil
	}

	if !hasAmount {
		return fmt.Sprintf("%s still has a balance in this group. Settle up before removing them.", name), nil
	}
	if amount.AmountMinor > 0 {
		return fmt.Sprintf("%s still has a balance in this group (is owed %s). Settle up before removing them.", name, formatBalance(amount)), nil
	}

	return fmt.Sprintf("%s still has a balance in this group (owes %s). Settle up before removing them.", name, formatBalance(amount)), nil
}

func capitaliseFirst(text string) string {
	if text == "" {
		return text
	}
	first, size := utf8.DecodeRuneInString(text)

	return string(unicode.ToUpper(first)) + text[size:]
}

func largestBalance(balances []money.Money) (money.Money, bool) {
	var chosen money.Money
	found := false
	for _, balance := range balances {
		if balance.AmountMinor == 0 {
			continue
		}
		if !found || absoluteMinor(balance.AmountMinor) > absoluteMinor(chosen.AmountMinor) {
			chosen = balance
			found = true
		}
	}

	return chosen, found
}

func formatBalance(amount money.Money) string {
	return fmt.Sprintf("%s %s", amount.Currency, money.FormatDecimal(absoluteMinor(amount.AmountMinor), amount.Currency))
}

func absoluteMinor(amount int64) int64 {
	if amount < 0 {
		return -amount
	}

	return amount
}
