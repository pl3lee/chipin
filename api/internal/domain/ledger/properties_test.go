package ledger

import (
	"fmt"
	"slices"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	"pgregory.net/rapid"

	"github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/pl3lee/chipin/api/internal/domain/split/splittest"
)

func drawEntry(t *rapid.T, people []PersonID, group GroupID) Entry {
	total := rapid.OneOf(
		rapid.Int64Range(1, 20),
		rapid.Int64Range(1, 1_000_000_000),
	).Draw(t, "total")
	entry := Entry{
		GroupID:  group,
		Currency: rapid.SampledFrom([]Currency{"USD", "EUR", "JPY"}).Draw(t, "currency"),
		Payers:   splittest.DrawPayers(t, total, people),
	}
	for i, owed := range splittest.DrawComposition(t, total, len(people)) {
		if owed > 0 {
			entry.Shares = append(entry.Shares, split.Share{PersonID: people[i], OwedMinor: owed})
		}
	}
	return entry
}

func drawEntries(t *rapid.T, people []PersonID, groups []GroupID) []Entry {
	return rapid.SliceOfN(rapid.Custom(func(t *rapid.T) Entry {
		return drawEntry(t, people, rapid.SampledFrom(groups).Draw(t, "group"))
	}), 1, 8).Draw(t, "entries")
}

func netsOfDebts(debts []Debt) map[Currency]map[PersonID]int64 {
	entries := make([]Entry, len(debts))
	for i, debt := range debts {
		entries[i] = Entry{
			Currency: debt.Currency,
			Payers:   []split.Payer{{PersonID: debt.To, PaidMinor: debt.AmountMinor}},
			Shares:   []split.Share{{PersonID: debt.From, OwedMinor: debt.AmountMinor}},
		}
	}
	return Nets(entries)
}

func diffNets(want, got map[Currency]map[PersonID]int64) string {
	ignoreSettled := cmp.Options{
		cmpopts.IgnoreMapEntries(func(_ PersonID, amount int64) bool { return amount == 0 }),
		cmpopts.IgnoreMapEntries(func(_ Currency, nets map[PersonID]int64) bool {
			for _, amount := range nets {
				if amount != 0 {
					return false
				}
			}
			return true
		}),
	}
	return cmp.Diff(want, got, ignoreSettled)
}

func TestNetsSumToZero(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		people := splittest.DrawPeople(t, 1)
		for currency, nets := range Nets(drawEntries(t, people, []GroupID{""})) {
			var sum int64
			for _, amount := range nets {
				sum += amount
			}
			if sum != 0 {
				t.Fatalf("%s nets sum to %d", currency, sum)
			}
		}
	})
}

func TestPairwiseEdgesKeepEveryNet(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		people := splittest.DrawPeople(t, 1)
		entry := drawEntry(t, people, "")
		edges := PairwiseEdges(entry)
		for _, edge := range edges {
			if edge.From == edge.To || edge.AmountMinor <= 0 {
				t.Fatalf("invalid edge %v", edge)
			}
		}
		if diff := diffNets(Nets([]Entry{entry}), netsOfDebts(edges)); diff != "" {
			t.Fatalf("edges change the nets (-entry +edges):\n%s", diff)
		}
	})
}

func TestControlledMatrixKeepsMargins(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		rows := rapid.SliceOfN(rapid.Int64Range(1, 30), 1, 8).Draw(t, "rows")
		var total int64
		for _, row := range rows {
			total += row
		}
		cols := splittest.DrawComposition(t, total, rapid.IntRange(1, 8).Draw(t, "columnCount"))

		matrix := controlledMatrix(rows, cols)
		rowSums := make([]int64, len(rows))
		colSums := make([]int64, len(cols))
		for r := range rows {
			for c := range cols {
				cell := matrix[r][c]
				rowSums[r] += cell
				colSums[c] += cell
				if floor := rows[r] * cols[c] / total; cell != floor && cell != floor+1 {
					t.Fatalf("cell (%d,%d) = %d, want %d or %d", r, c, cell, floor, floor+1)
				}
			}
		}
		if diff := cmp.Diff(rows, rowSums); diff != "" {
			t.Fatalf("row sums (-want +got):\n%s", diff)
		}
		if diff := cmp.Diff(cols, colSums); diff != "" {
			t.Fatalf("column sums (-want +got):\n%s", diff)
		}
	})
}

func TestGroupDebtsSettleEveryNet(t *testing.T) {
	t.Parallel()

	for _, simplify := range []bool{false, true} {
		t.Run(fmt.Sprintf("simplify=%t", simplify), func(t *testing.T) {
			t.Parallel()
			rapid.Check(t, func(t *rapid.T) {
				people := splittest.DrawPeople(t, 1)
				entries := drawEntries(t, people, []GroupID{"group"})
				debts := GroupDebts(entries, simplify)
				if diff := diffNets(Nets(entries), netsOfDebts(debts)); diff != "" {
					t.Fatalf("debts change the nets (-entries +debts):\n%s", diff)
				}

				type pair struct {
					currency Currency
					low      PersonID
					high     PersonID
				}
				seen := make(map[pair]bool)
				perCurrency := make(map[Currency]int)
				for _, debt := range debts {
					key := pair{debt.Currency, min(debt.From, debt.To), max(debt.From, debt.To)}
					if seen[key] {
						t.Fatalf("pair %v has more than one debt: %v", key, debts)
					}
					seen[key] = true
					perCurrency[debt.Currency]++
				}
				for currency, count := range perCurrency {
					if simplify && count >= len(people) {
						t.Fatalf("%d simplified %s debts for %d people", count, currency, len(people))
					}
				}
				reordered := GroupDebts(rapid.Permutation(entries).Draw(t, "reordered"), simplify)
				if diff := cmp.Diff(debts, reordered); diff != "" {
					t.Fatalf("debts depend on entry order:\n%s", diff)
				}
			})
		})
	}
}

func TestFriendBalancesAgreeAcrossViews(t *testing.T) {
	t.Parallel()

	type friendship struct {
		me       PersonID
		friend   PersonID
		currency Currency
	}
	rapid.Check(t, func(t *rapid.T) {
		people := splittest.DrawPeople(t, 1)
		entries := drawEntries(t, people, []GroupID{"", "g1", "g2"})
		simplify := map[GroupID]bool{
			"g1": rapid.Bool().Draw(t, "simplifyG1"),
			"g2": rapid.Bool().Draw(t, "simplifyG2"),
		}
		totals := make(map[friendship]int64)
		sums := make(map[Currency]map[PersonID]int64)
		for _, me := range people {
			balances := FriendBalances(me, entries, simplify)
			if !slices.IsSortedFunc(balances, func(a, b FriendBalance) int {
				if a.PersonID != b.PersonID {
					return strings.Compare(string(a.PersonID), string(b.PersonID))
				}
				return strings.Compare(string(a.Currency), string(b.Currency))
			}) {
				t.Fatalf("balances are not sorted by person and currency: %v", balances)
			}
			for _, balance := range balances {
				breakdown := balance.DirectMinor
				for _, group := range balance.Groups {
					if group.AmountMinor == 0 {
						t.Fatalf("%v lists a settled group", balance)
					}
					breakdown += group.AmountMinor
				}
				if breakdown != balance.TotalMinor {
					t.Fatalf("breakdown of %v sums to %d", balance, breakdown)
				}
				totals[friendship{me, balance.PersonID, balance.Currency}] = balance.TotalMinor
				if sums[balance.Currency] == nil {
					sums[balance.Currency] = make(map[PersonID]int64)
				}
				sums[balance.Currency][me] += balance.TotalMinor
			}
		}
		if diff := diffNets(Nets(entries), sums); diff != "" {
			t.Fatalf("friend balances do not sum to the nets (-nets +friends):\n%s", diff)
		}
		for key, total := range totals {
			if mirrored := totals[friendship{key.friend, key.me, key.currency}]; mirrored != -total {
				t.Fatalf("%v is %d, but the friend sees %d", key, total, mirrored)
			}
		}
	})
}
