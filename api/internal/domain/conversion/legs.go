package conversion

import (
	"encoding/json"
	"fmt"
	"slices"
	"strings"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/money"
)

type legRecord struct {
	PersonID string           `json:"person_id"`
	From     []legMoneyRecord `json:"from"`
	To       legMoneyRecord   `json:"to"`
}

type legMoneyRecord struct {
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amount_minor"`
}

// MarshalLegs encodes the legs snapshot a conversion stores.
func MarshalLegs(legs []Leg) ([]byte, error) {
	records := make([]legRecord, 0, len(legs))
	for _, leg := range legs {
		from := make([]legMoneyRecord, 0, len(leg.From))
		for _, amount := range leg.From {
			from = append(from, legMoneyRecord{Currency: amount.Currency.String(), AmountMinor: amount.AmountMinor})
		}
		records = append(records, legRecord{
			PersonID: leg.PersonID.String(),
			From:     from,
			To:       legMoneyRecord{Currency: leg.To.Currency.String(), AmountMinor: leg.To.AmountMinor},
		})
	}
	marshalled, err := json.Marshal(records)
	if err != nil {
		return nil, fmt.Errorf("marshal conversion legs: %w", err)
	}

	return marshalled, nil
}

// UnmarshalLegs decodes a stored legs snapshot.
func UnmarshalLegs(payload []byte) ([]Leg, error) {
	if len(payload) == 0 {
		return []Leg{}, nil
	}
	records := make([]legRecord, 0)
	if err := json.Unmarshal(payload, &records); err != nil {
		return nil, fmt.Errorf("unmarshal conversion legs: %w", err)
	}
	legs := make([]Leg, 0, len(records))
	for _, record := range records {
		personID, err := uuid.Parse(record.PersonID)
		if err != nil {
			return nil, fmt.Errorf("unmarshal conversion leg person: %w", err)
		}
		from := make([]money.Money, 0, len(record.From))
		for _, amount := range record.From {
			from = append(from, money.Money{Currency: money.Currency(amount.Currency), AmountMinor: amount.AmountMinor})
		}
		legs = append(legs, Leg{
			PersonID: personID,
			From:     from,
			To:       money.Money{Currency: money.Currency(record.To.Currency), AmountMinor: record.To.AmountMinor},
		})
	}

	return legs, nil
}

// RenameLegsPerson moves one person's balances to another person in a snapshot.
// When both already hold a leg, the two become one: their per-currency balances
// add up, which is what the two people's balances are once they are one person.
func RenameLegsPerson(legs []Leg, from, to uuid.UUID) []Leg {
	renamed := make([]Leg, 0, len(legs))
	positions := make(map[uuid.UUID]int, len(legs))
	for _, leg := range legs {
		personID := leg.PersonID
		if personID == from {
			personID = to
		}
		position, ok := positions[personID]
		if !ok {
			positions[personID] = len(renamed)
			renamed = append(renamed, Leg{PersonID: personID, From: slices.Clone(leg.From), To: leg.To})
			continue
		}
		merged := &renamed[position]
		merged.From = targetLast(addMoney(merged.From, leg.From), merged.To.Currency)
		merged.To.AmountMinor += leg.To.AmountMinor
	}
	slices.SortFunc(renamed, func(a, b Leg) int {
		return strings.Compare(a.PersonID.String(), b.PersonID.String())
	})

	return renamed
}

func targetLast(parts []money.Money, target money.Currency) []money.Money {
	for i, part := range parts {
		if part.Currency == target && i != len(parts)-1 {
			return append(append([]money.Money{}, parts[:i]...), append(parts[i+1:], part)...)
		}
	}

	return parts
}

// addMoney adds balances per currency, drops the currencies that cancel out and
// keeps the result sorted by currency, as the planner writes it.
func addMoney(left, right []money.Money) []money.Money {
	amounts := make(map[money.Currency]int64, len(left)+len(right))
	for _, amount := range slices.Concat(left, right) {
		amounts[amount.Currency] += amount.AmountMinor
	}
	currencies := make([]money.Currency, 0, len(amounts))
	for currency := range amounts {
		currencies = append(currencies, currency)
	}
	slices.SortFunc(currencies, func(a, b money.Currency) int {
		return strings.Compare(a.String(), b.String())
	})
	summed := make([]money.Money, 0, len(currencies))
	for _, currency := range currencies {
		if amounts[currency] == 0 {
			continue
		}
		summed = append(summed, money.Money{Currency: currency, AmountMinor: amounts[currency]})
	}

	return summed
}
