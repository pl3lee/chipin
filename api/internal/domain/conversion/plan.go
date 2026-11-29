package conversion

import (
	"cmp"
	"fmt"
	"math/big"
	"slices"
	"strings"

	"github.com/google/uuid"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
)

// Plan converts every net in nets other than the target currency into target.
// rates holds one table per converted currency, based on that currency, as the
// FX gateway quotes them. Each converted currency gets one entry that zeroes its
// nets and the target gets one entry that hands every person the converted value
// of their net, its rounding fixed by largest remainder and lower person id so
// it stays zero-sum. A currency without a rate returns fx.ErrRateNotFound;
// nothing to convert returns ErrNothingToConvert.
func Plan(nets map[money.Currency]map[uuid.UUID]int64, target money.Currency, rates map[money.Currency]domainfx.Rates) (Result, error) {
	if !target.Valid() {
		return Result{}, fmt.Errorf("%w: %q", ErrInvalidTarget, target)
	}
	sources := make([]money.Currency, 0, len(nets))
	for currency, byPerson := range nets {
		if currency != target && hasAmount(byPerson) {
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
		Table:  Table{Base: target, Quotes: make(map[money.Currency]string, len(sources))},
	}
	exact := make(map[uuid.UUID]*big.Rat)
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
		if table.Date > result.Table.Date {
			result.Table.Date = table.Date
		}
		entry, err := zeroingEntry(currency, nets[currency], table, target, exact)
		if err != nil {
			return Result{}, err
		}
		result.Entries = append(result.Entries, entry)
	}

	converted, err := fixRounding(exact)
	if err != nil {
		return Result{}, err
	}
	if entry := convertedEntry(target, converted); entry != nil {
		result.Entries = append(result.Entries, *entry)
	}
	result.Legs = buildLegs(nets, sources, target, converted)

	return result, nil
}

// zeroingEntry zeroes one currency's nets: the people with a negative net pay
// it, the people with a positive net owe it. It also accumulates each person's
// exact net in the target currency's minor units.
func zeroingEntry(
	currency money.Currency,
	nets map[uuid.UUID]int64,
	table domainfx.Rates,
	target money.Currency,
	exact map[uuid.UUID]*big.Rat,
) (Entry, error) {
	entry := Entry{Currency: currency}
	for _, person := range sortedPeople(nets) {
		net := nets[person]
		if net == 0 {
			continue
		}
		value, err := table.Exact(net, target)
		if err != nil {
			return Entry{}, fmt.Errorf("convert %s %s: %w", currency, target, err)
		}
		if accumulated, ok := exact[person]; ok {
			accumulated.Add(accumulated, value)
		} else {
			exact[person] = value
		}
		if net < 0 {
			entry.Payers = append(entry.Payers, split.Payer{
				PersonID:  split.PersonID(person.String()),
				PaidMinor: -net,
			})
			continue
		}
		entry.Shares = append(entry.Shares, split.Share{
			PersonID:  split.PersonID(person.String()),
			OwedMinor: net,
		})
	}

	return entry, nil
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
	nets map[money.Currency]map[uuid.UUID]int64,
	sources []money.Currency,
	target money.Currency,
	converted map[uuid.UUID]int64,
) []Leg {
	legs := make([]Leg, 0, len(converted))
	for _, person := range sortedPeople(converted) {
		from := make([]money.Money, 0, len(sources))
		for _, currency := range sources {
			if amount := nets[currency][person]; amount != 0 {
				from = append(from, money.Money{Currency: currency, AmountMinor: amount})
			}
		}
		legs = append(legs, Leg{
			PersonID: person,
			From:     from,
			To:       money.Money{Currency: target, AmountMinor: nets[target][person] + converted[person]},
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

func hasAmount(amounts map[uuid.UUID]int64) bool {
	for _, amount := range amounts {
		if amount != 0 {
			return true
		}
	}

	return false
}
