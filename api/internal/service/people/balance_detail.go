package people

import (
	"context"
	"fmt"
	"unicode"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

func (s *PeopleServiceImpl) friendBalanceDetail(ctx context.Context, me uuid.UUID, person user.User) (string, error) {
	balance, err := s.balanceChecker.GetFriendBalance(ctx, balanceservice.FriendBalanceInput{
		Me:    me,
		Other: person.ID,
	})
	if err != nil {
		return "", fmt.Errorf("get friend balance: %w", err)
	}

	name := capitaliseFirst(person.Name)
	amount, hasAmount := largestBalance(balance.Balances)
	switch {
	case !hasAmount:
		return fmt.Sprintf("%s still has a balance with you. Settle up before removing them.", name), nil
	case amount.AmountMinor > 0:
		return fmt.Sprintf("%s still has a balance with you (owes you %s). Settle up before removing them.", name, formatBalance(amount)), nil
	default:
		return fmt.Sprintf("%s still has a balance with you (you owe them %s). Settle up before removing them.", name, formatBalance(amount)), nil
	}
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
