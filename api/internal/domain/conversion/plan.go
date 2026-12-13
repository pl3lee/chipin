package conversion

import (
	"cmp"
	"fmt"
	"math/big"
	"slices"
	"strings"

	"github.com/google/uuid"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
)

// Plan moves a scope's balances into target. debts is the pairwise view the
// balance code shows for the scope, so each converted currency gets one entry
// per debt that reverses it: the person who owes pays its amount and the person
// who is owed takes it, which zeroes the nets and every pair at once.
// targetBalances holds each person's existing balance in target, which the
// converted value is added to. rates holds one table per converted currency,
// based on that currency, as the FX gateway quotes them.
//
// The target currency gets one entry that hands every person the converted
// value of their net, its rounding fixed by largest remainder and lower person
// id so it stays zero-sum. A currency without a rate returns
// fx.ErrRateNotFound; nothing to convert returns ErrNothingToConvert.
func Plan(
	debts []ledger.Debt,
	targetBalances map[uuid.UUID]int64,
	target money.Currency,
	rates map[money.Currency]domainfx.Rates,
) (Result, error) {
	if !target.Valid() {
		return Result{}, fmt.Errorf("%w: %q", ErrInvalidTarget, target)
	}
	byCurrency, err := debtsByCurrency(debts)
	if err != nil {
		return Result{}, err
	}
	sources := make([]money.Currency, 0, len(byCurrency))
	for currency := range byCurrency {
		if currency != target {
			sources = append(sources, currency)
		}
	}
	slices.SortFunc(sources, func(a, b money.Currency) int {
		return strings.Compare(a.String(), b.String())
	})
	if len(sources) == 0 {
		return Result{}, ErrNothingToConvert
	}

	result := Result{
		Target: target,
		Table: Table{
			Base:       target,
			Quotes:     make(map[money.Currency]string, len(sources)),
			QuoteDates: make(map[money.Currency]string, len(sources)),
		},
	}
	exact := make(map[uuid.UUID]*big.Rat)
	sourceNets := make(map[money.Currency]map[uuid.UUID]int64, len(sources))
	for _, currency := range sources {
		table, ok := rates[currency]
		if !ok || table.Base != currency {
			return Result{}, fmt.Errorf("%w: %s to %s", domainfx.ErrRateNotFound, currency, target)
		}
		quote, ok := table.Quotes[target]
		if !ok {
			return Result{}, fmt.Errorf("%w: %s to %s", domainfx.ErrRateNotFound, currency, target)
		}
		result.Table.Quotes[currency] = quote
		if date := table.QuoteDates[currency]; date != "" {
			result.Table.QuoteDates[currency] = date
		} else {
			result.Table.QuoteDates[currency] = table.Date
		}
		if table.Date > result.Table.Date {
			result.Table.Date = table.Date
		}
		nets := make(map[uuid.UUID]int64, 2*len(byCurrency[currency]))
		for _, debt := range byCurrency[currency] {
			value, convertErr := table.Exact(debt.amount, target)
			if convertErr != nil {
				return Result{}, fmt.Errorf("convert %s %s: %w", currency, target, convertErr)
			}
			accumulate(exact, debt.from, new(big.Rat).Neg(value))
			accumulate(exact, debt.to, value)
			nets[debt.from] -= debt.amount
			nets[debt.to] += debt.amount
			result.Entries = append(result.Entries, Entry{
				Currency: currency,
				Payers:   []split.Payer{{PersonID: split.PersonID(debt.from.String()), PaidMinor: debt.amount}},
				Shares:   []split.Share{{PersonID: split.PersonID(debt.to.String()), OwedMinor: debt.amount}},
			})
		}
		sourceNets[currency] = nets
	}

	converted, err := fixRounding(exact)
	if err != nil {
		return Result{}, err
	}
	if entry := convertedEntry(target, converted); entry != nil {
		result.Entries = append(result.Entries, *entry)
	}
	result.Legs = buildLegs(sourceNets, sources, targetBalances, target, converted)

	return result, nil
}

// pairDebt is one pairwise debt of the scope in a person's id space.
type pairDebt struct {
	from   uuid.UUID
	to     uuid.UUID
	amount int64
}

// debtsByCurrency groups the scope's debts by currency, each currency's debts
// sorted by payer and then payee.
func debtsByCurrency(debts []ledger.Debt) (map[money.Currency][]pairDebt, error) {
	grouped := make(map[money.Currency][]pairDebt)
	for _, item := range debts {
		if item.AmountMinor <= 0 || item.From == item.To {
			continue
		}
		from, err := uuid.Parse(string(item.From))
		if err != nil {
			return nil, fmt.Errorf("parse debt person id: %w", err)
		}
		to, err := uuid.Parse(string(item.To))
		if err != nil {
			return nil, fmt.Errorf("parse debt person id: %w", err)
		}
		grouped[item.Currency] = append(grouped[item.Currency], pairDebt{from: from, to: to, amount: item.AmountMinor})
	}
	for _, currencyDebts := range grouped {
		slices.SortFunc(currencyDebts, func(a, b pairDebt) int {
			if c := strings.Compare(a.from.String(), b.from.String()); c != 0 {
				return c
			}
			return strings.Compare(a.to.String(), b.to.String())
		})
	}

	return grouped, nil
}

func accumulate(exact map[uuid.UUID]*big.Rat, person uuid.UUID, value *big.Rat) {
	if accumulated, ok := exact[person]; ok {
		accumulated.Add(accumulated, value)
		return
	}
	exact[person] = value
}

// fixRounding rounds every exact target value half away from zero, then moves
// single minor units until the values add up to zero again. Units leave the most
// over-rounded people first and reach the most under-rounded people first; ties
// go to the lower person id.
func fixRounding(exact map[uuid.UUID]*big.Rat) (map[uuid.UUID]int64, error) {
	people := make([]uuid.UUID, 0, len(exact))
	for person := range exact {
		people = append(people, person)
	}
	slices.SortFunc(people, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})

	rounded := make(map[uuid.UUID]int64, len(people))
	var residual int64
	for _, person := range people {
		value, err := domainfx.Round(exact[person])
		if err != nil {
			return nil, fmt.Errorf("round converted amount: %w", err)
		}
		rounded[person] = value
		residual += value
	}
	if residual == 0 {
		return rounded, nil
	}

	errors := make([]roundingError, 0, len(people))
	for _, person := range people {
		errors = append(errors, roundingError{
			person:    person,
			remainder: new(big.Rat).Sub(new(big.Rat).SetInt64(rounded[person]), exact[person]),
		})
	}
	slices.SortFunc(errors, func(a, b roundingError) int {
		comparison := a.remainder.Cmp(b.remainder)
		if residual > 0 {
			comparison = -comparison
		}
		if comparison != 0 {
			return comparison
		}
		return cmp.Compare(a.person.String(), b.person.String())
	})
	units := residual
	if units < 0 {
		units = -units
	}
	if units > int64(len(errors)) {
		return nil, fmt.Errorf("%w: %d units over %d people", ErrRoundingFailed, units, len(errors))
	}
	step := int64(-1)
	if residual < 0 {
		step = 1
	}
	for _, item := range errors[:units] {
		rounded[item.person] += step
	}

	return rounded, nil
}

// convertedEntry gives each person the converted value of their old net: a
// positive value is paid in, a negative one is owed.
func convertedEntry(currency money.Currency, converted map[uuid.UUID]int64) *Entry {
	entry := Entry{Currency: currency}
	for _, person := range sortedPeople(converted) {
		value := converted[person]
		switch {
		case value > 0:
			entry.Payers = append(entry.Payers, split.Payer{
				PersonID:  split.PersonID(person.String()),
				PaidMinor: value,
			})
		case value < 0:
			entry.Shares = append(entry.Shares, split.Share{
				PersonID:  split.PersonID(person.String()),
				OwedMinor: -value,
			})
		}
	}
	if len(entry.Payers) == 0 || len(entry.Shares) == 0 {
		return nil
	}

	return &entry
}

func buildLegs(
	sourceNets map[money.Currency]map[uuid.UUID]int64,
	sources []money.Currency,
	targetBalances map[uuid.UUID]int64,
	target money.Currency,
	converted map[uuid.UUID]int64,
) []Leg {
	legs := make([]Leg, 0, len(converted))
	for _, person := range sortedPeople(converted) {
		from := make([]money.Money, 0, len(sources))
		for _, currency := range sources {
			if amount := sourceNets[currency][person]; amount != 0 {
				from = append(from, money.Money{Currency: currency, AmountMinor: amount})
			}
		}
		if len(from) == 0 {
			continue
		}
		if amount := targetBalances[person]; amount != 0 {
			from = append(from, money.Money{Currency: target, AmountMinor: amount})
		}
		legs = append(legs, Leg{
			PersonID: person,
			From:     from,
			To:       money.Money{Currency: target, AmountMinor: targetBalances[person] + converted[person]},
		})
	}

	return legs
}

type roundingError struct {
	person    uuid.UUID
	remainder *big.Rat
}

func sortedPeople(amounts map[uuid.UUID]int64) []uuid.UUID {
	people := make([]uuid.UUID, 0, len(amounts))
	for person := range amounts {
		people = append(people, person)
	}
	slices.SortFunc(people, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})

	return people
}
