package conversion

import (
	"fmt"
	"math/big"
	"testing"

	"github.com/google/uuid"
	"pgregory.net/rapid"

	"github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/pl3lee/chipin/api/internal/domain/split/splittest"
)

func drawRates(t *rapid.T, sources []money.Currency, target money.Currency) map[money.Currency]fx.Rates {
	rates := make(map[money.Currency]fx.Rates, len(sources))
	for _, source := range sources {
		units := rapid.Int64Range(1, 2_000_000).Draw(t, "rate")
		rates[source] = fx.Rates{
			Base: source, Date: "2026-11-19",
			Quotes: map[money.Currency]string{target: fmt.Sprintf("%d.%04d", units/10_000, units%10_000)},
		}
	}
	return rates
}

func TestPlanMovesEveryBalanceIntoTheTarget(t *testing.T) {
	t.Parallel()

	const target = money.Currency("CAD")
	sources := []money.Currency{"JPY", "KWD", "USD"}
	rapid.Check(t, func(t *rapid.T) {
		people := splittest.DrawPeople(t, 2)
		simplify := rapid.Bool().Draw(t, "simplify")
		entries := []ledger.Entry{{
			Currency: rapid.SampledFrom(sources).Draw(t, "firstCurrency"),
			Payers:   []split.Payer{{PersonID: people[0], PaidMinor: 1}},
			Shares:   []split.Share{{PersonID: people[1], OwedMinor: 1}},
		}}
		for range rapid.IntRange(0, 6).Draw(t, "entryCount") {
			total := rapid.Int64Range(1, 10_000_000).Draw(t, "total")
			entry := ledger.Entry{
				Currency: rapid.SampledFrom(append(sources, target)).Draw(t, "currency"),
				Payers:   splittest.DrawPayers(t, total, people),
			}
			for i, owed := range splittest.DrawComposition(t, total, len(people)) {
				entry.Shares = append(entry.Shares, split.Share{PersonID: people[i], OwedMinor: owed})
			}
			entries = append(entries, entry)
		}
		rates := drawRates(t, sources, target)
		before := ledger.Nets(entries)
		targetBalances := make(map[uuid.UUID]int64)
		for person, amount := range before[target] {
			targetBalances[uuid.MustParse(string(person))] = amount
		}

		debts := ledger.GroupDebts(entries, simplify)
		var sourceDebts []ledger.Debt
		for _, debt := range debts {
			if debt.Currency != target {
				sourceDebts = append(sourceDebts, debt)
			}
		}
		if len(sourceDebts) == 0 {
			t.Skip("the entries cancel out")
		}
		result, err := Plan(debts, targetBalances, target, rates)
		if err != nil {
			t.Fatalf("Plan() error: %v", err)
		}

		after := entries
		for _, entry := range result.Entries {
			after = append(after, ledger.Entry{Currency: entry.Currency, Payers: entry.Payers, Shares: entry.Shares})
		}
		for _, debt := range ledger.GroupDebts(after, simplify) {
			if debt.Currency != target {
				t.Fatalf("conversion leaves %v", debt)
			}
		}

		nets := ledger.Nets(after)[target]
		var targetSum int64
		for _, amount := range nets {
			targetSum += amount
		}
		if targetSum != 0 {
			t.Fatalf("%s nets sum to %d after the conversion", target, targetSum)
		}
		legs := make(map[split.PersonID]bool)
		for _, leg := range result.Legs {
			person := split.PersonID(leg.PersonID.String())
			if legs[person] {
				t.Fatalf("%s has more than one leg", person)
			}
			legs[person] = true
			if nets[person] != leg.To.AmountMinor {
				t.Fatalf("%s holds %d, but the leg says %d", person, nets[person], leg.To.AmountMinor)
			}
		}
		for _, debt := range sourceDebts {
			for _, person := range []split.PersonID{debt.From, debt.To} {
				if before[debt.Currency][person] != 0 && !legs[person] {
					t.Fatalf("%s has a %s balance but no leg", person, debt.Currency)
				}
			}
		}
		for _, person := range people {
			exact := new(big.Rat)
			for _, source := range sources {
				value, err := rates[source].Exact(before[source][person], target)
				if err != nil {
					t.Fatalf("Exact() error: %v", err)
				}
				exact.Add(exact, value)
			}
			moved := new(big.Rat).SetInt64(nets[person] - before[target][person])
			if off := moved.Sub(moved, exact); off.Abs(off).Cmp(big.NewRat(1, 1)) >= 0 {
				t.Fatalf("%s is off the exact value %s by %s", person, exact.FloatString(4), off.FloatString(4))
			}
		}
	})
}
