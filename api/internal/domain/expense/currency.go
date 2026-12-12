package expense

import (
	"fmt"
	"math/big"
	"strconv"
	"strings"

	"github.com/google/uuid"

	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
)

type RestateField string

const (
	RestateFieldTotal       RestateField = "total"
	RestateFieldExtras      RestateField = "extras"
	RestateFieldPayer       RestateField = "payer"
	RestateFieldParticipant RestateField = "participant"
	RestateFieldItem        RestateField = "item"
)

type RestatedMoney struct {
	Currency     domainmoney.Currency
	TotalMinor   int64
	ExtrasMinor  int64
	Payers       []Payer
	Participants []Participant
	Items        []ItemInput
}

type RestateFailure struct {
	Field       RestateField
	AmountMinor int64
	From        domainmoney.Currency
	To          domainmoney.Currency
}

func (f RestateFailure) Error() string {
	return fmt.Sprintf("amount %s %s does not fit %s", domainmoney.FormatDecimal(f.AmountMinor, f.From), f.From, f.To)
}

type RestateError struct {
	Failures []RestateFailure
}

func (e *RestateError) Error() string {
	parts := make([]string, 0, len(e.Failures))
	for _, failure := range e.Failures {
		parts = append(parts, failure.Error())
	}

	return strings.Join(parts, "; ")
}

func (e *RestateError) Is(target error) bool {
	return target == ErrAmountDoesNotFitCurrency
}

// RestatedIn returns the expense's money parts keeping every written amount in
// the target currency. Percent and shares participant values are not money and
// stay unchanged. When an amount does not fit the target currency's decimals
// it returns a RestateError naming each such amount; parts that fit are still
// populated and parts that do not are left at zero.
func (e Expense) RestatedIn(target domainmoney.Currency) (RestatedMoney, error) {
	if !target.Valid() {
		return RestatedMoney{}, fmt.Errorf("%w: %q", ErrInvalidCurrency, target)
	}
	from := e.Currency
	out := RestatedMoney{Currency: target}
	var failures []RestateFailure
	restate := func(field RestateField, amount int64) int64 {
		restated, ok := restateMinor(amount, from, target)
		if !ok {
			failures = append(failures, RestateFailure{Field: field, AmountMinor: amount, From: from, To: target})

			return 0
		}

		return restated
	}

	out.TotalMinor = restate(RestateFieldTotal, e.TotalMinor)
	out.ExtrasMinor = restate(RestateFieldExtras, e.ExtrasMinor)
	out.Payers = make([]Payer, 0, len(e.Payers))
	for _, payer := range e.Payers {
		out.Payers = append(out.Payers, Payer{Person: payer.Person, PaidMinor: restate(RestateFieldPayer, payer.PaidMinor)})
	}
	out.Participants = make([]Participant, 0, len(e.Shares))
	for _, share := range e.Shares {
		value := share.Value
		if e.SplitMethod == domainsplit.MethodExact || e.SplitMethod == domainsplit.MethodAdjustment {
			amount, parseErr := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
			if parseErr != nil {
				return out, fmt.Errorf("%w: participant value %q is not a whole number of minor units", ErrInvalidSplit, value)
			}
			value = strconv.FormatInt(restate(RestateFieldParticipant, amount), 10)
		}
		out.Participants = append(out.Participants, Participant{PersonID: share.Person.ID, Value: value})
	}
	out.Items = make([]ItemInput, 0, len(e.Items))
	for _, item := range e.Items {
		personIDs := make([]uuid.UUID, 0, len(item.People))
		for _, person := range item.People {
			personIDs = append(personIDs, person.ID)
		}
		out.Items = append(out.Items, ItemInput{
			ID:          item.ID,
			Name:        item.Name,
			AmountMinor: restate(RestateFieldItem, item.AmountMinor),
			PersonIDs:   personIDs,
		})
	}
	if len(failures) > 0 {
		return out, &RestateError{Failures: failures}
	}

	return out, nil
}

func restateMinor(amount int64, from, to domainmoney.Currency) (int64, bool) {
	diff := domainmoney.Exponent(to) - domainmoney.Exponent(from)
	value := new(big.Int).SetInt64(amount)
	if diff == 0 {
		return amount, true
	}
	scale := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(absInt(diff))), nil)
	if diff > 0 {
		value.Mul(value, scale)
	} else {
		remainder := new(big.Int)
		value.QuoRem(value, scale, remainder)
		if remainder.Sign() != 0 {
			return 0, false
		}
	}
	if !value.IsInt64() {
		return 0, false
	}

	return value.Int64(), true
}

func absInt(value int) int {
	if value < 0 {
		return -value
	}

	return value
}
