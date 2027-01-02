package ledger

import (
	"slices"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/pl3lee/chipin/api/internal/domain/split"
)

func payer(value string, amount int64) split.Payer {
	return split.Payer{PersonID: split.PersonID(value), PaidMinor: amount}
}

func share(value string, amount int64) split.Share {
	return split.Share{PersonID: split.PersonID(value), OwedMinor: amount}
}

func debt(from, to string, currency Currency, amount int64) Debt {
	return Debt{From: PersonID(from), To: PersonID(to), Currency: currency, AmountMinor: amount}
}

func entry(id string, group GroupID, currency Currency, payers []split.Payer, shares []split.Share) Entry {
	return Entry{ID: id, GroupID: group, Currency: currency, Payers: payers, Shares: shares}
}

func TestNets(t *testing.T) {
	t.Parallel()

	entries := []Entry{
		entry("expense-usd", "", "USD", []split.Payer{payer("alice", 5000), payer("bob", 3000)}, []split.Share{share("alice", 4000), share("bob", 4000)}),
		entry("payment-usd", "", "USD", []split.Payer{payer("bob", 500)}, []split.Share{share("alice", 500)}),
		entry("zero-usd", "", "USD", []split.Payer{payer("carol", 100)}, []split.Share{share("carol", 100)}),
		entry("expense-eur", "", "EUR", []split.Payer{payer("alice", 1000)}, []split.Share{share("bob", 1000)}),
	}
	want := map[Currency]map[PersonID]int64{
		"USD": {"alice": 500, "bob": -500, "carol": 0},
		"EUR": {"alice": 1000, "bob": -1000},
	}
	if diff := cmp.Diff(want, Nets(entries)); diff != "" {
		t.Errorf("Nets() mismatch (-want +got):\n%s", diff)
	}
}

func TestPairwiseEdges(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		entry Entry
		want  []Debt
	}{
		{
			name: "two payers three participants with a payer participant",
			entry: entry("two-payers", "", "USD",
				[]split.Payer{payer("bob", 400), payer("alice", 800)},
				[]split.Share{share("carol", 400), share("alice", 400), share("bob", 400)},
			),
			want: []Debt{
				debt("alice", "bob", "USD", 133),
				debt("bob", "alice", "USD", 267),
				debt("carol", "alice", "USD", 266),
				debt("carol", "bob", "USD", 134),
			},
		},
		{
			name: "single payer drops the payers own share",
			entry: entry("single-payer", "", "USD",
				[]split.Payer{payer("alice", 1000)},
				[]split.Share{share("alice", 400), share("bob", 300), share("carol", 300)},
			),
			want: []Debt{
				debt("bob", "alice", "USD", 300),
				debt("carol", "alice", "USD", 300),
			},
		},
		{
			name: "three even payers need the augmenting pass",
			entry: entry("augment", "", "USD",
				[]split.Payer{payer("alice", 2), payer("bob", 2), payer("carol", 2)},
				[]split.Share{share("alice", 2), share("bob", 2), share("carol", 2)},
			),
			want: []Debt{
				debt("alice", "bob", "USD", 1),
				debt("alice", "carol", "USD", 1),
				debt("bob", "alice", "USD", 1),
				debt("carol", "alice", "USD", 1),
			},
		},
		{
			name: "non positive payers and shares are ignored",
			entry: entry("filtered", "", "USD",
				[]split.Payer{payer("alice", 100), payer("bob", 0), payer("carol", -10)},
				[]split.Share{share("alice", 100), share("bob", 0), share("carol", -10)},
			),
			want: nil,
		},
		{
			name: "mismatched totals fall back to row allocation",
			entry: entry("mismatch", "", "USD",
				[]split.Payer{payer("bob", 200)},
				[]split.Share{share("alice", 100)},
			),
			want: []Debt{debt("alice", "bob", "USD", 100)},
		},
		{
			name:  "no payers",
			entry: entry("no-payers", "", "USD", nil, []split.Share{share("alice", 100)}),
			want:  nil,
		},
		{
			name:  "no shares",
			entry: entry("no-shares", "", "USD", []split.Payer{payer("alice", 100)}, nil),
			want:  nil,
		},
		{
			name:  "empty entry",
			entry: Entry{},
			want:  nil,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got := PairwiseEdges(test.entry)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("PairwiseEdges() mismatch (-want +got):\n%s", diff)
			}
			if !slices.IsSortedFunc(got, compareDebts) {
				t.Errorf("PairwiseEdges() is not sorted: %v", got)
			}
			for _, edge := range got {
				if edge.AmountMinor <= 0 || edge.From == edge.To {
					t.Errorf("PairwiseEdges() returned an invalid edge: %v", edge)
				}
			}
			var paid, owed int64
			for _, payment := range test.entry.Payers {
				if payment.PaidMinor > 0 {
					paid += payment.PaidMinor
				}
			}
			for _, part := range test.entry.Shares {
				if part.OwedMinor > 0 {
					owed += part.OwedMinor
				}
			}
			validAmounts := true
			for _, payment := range test.entry.Payers {
				if payment.PaidMinor <= 0 {
					validAmounts = false
				}
			}
			for _, part := range test.entry.Shares {
				if part.OwedMinor < 0 {
					validAmounts = false
				}
			}
			if paid == owed && owed > 0 && validAmounts {
				for _, person := range nettedPeople(test.entry) {
					var trueNet, edgeNet int64
					for _, payment := range test.entry.Payers {
						if payment.PersonID == person {
							trueNet += payment.PaidMinor
						}
					}
					for _, part := range test.entry.Shares {
						if part.PersonID == person {
							trueNet -= part.OwedMinor
						}
					}
					for _, edge := range got {
						switch {
						case edge.To == person:
							edgeNet += edge.AmountMinor
						case edge.From == person:
							edgeNet -= edge.AmountMinor
						}
					}
					if edgeNet != trueNet {
						t.Errorf("PairwiseEdges() net for %s = %d, want %d", person, edgeNet, trueNet)
					}
				}
			}
		})
	}
}

func nettedPeople(entry Entry) []PersonID {
	seen := make(map[PersonID]struct{})
	var people []PersonID
	for _, payment := range entry.Payers {
		if _, ok := seen[payment.PersonID]; ok {
			continue
		}
		seen[payment.PersonID] = struct{}{}
		people = append(people, payment.PersonID)
	}
	for _, part := range entry.Shares {
		if _, ok := seen[part.PersonID]; ok {
			continue
		}
		seen[part.PersonID] = struct{}{}
		people = append(people, part.PersonID)
	}
	slices.Sort(people)
	return people
}

func TestNetDebts(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		debts []Debt
		want  []Debt
	}{
		{
			name:  "nets opposite directions",
			debts: []Debt{debt("alice", "bob", "USD", 10), debt("bob", "alice", "USD", 4)},
			want:  []Debt{debt("alice", "bob", "USD", 6)},
		},
		{
			name:  "zero result is dropped",
			debts: []Debt{debt("alice", "bob", "USD", 10), debt("bob", "alice", "USD", 10)},
			want:  nil,
		},
		{
			name:  "self and zero debts are dropped",
			debts: []Debt{debt("alice", "alice", "USD", 5), debt("alice", "bob", "USD", 0), debt("bob", "alice", "USD", 3)},
			want:  []Debt{debt("bob", "alice", "USD", 3)},
		},
		{
			name:  "currencies stay separate",
			debts: []Debt{debt("alice", "bob", "USD", 10), debt("bob", "alice", "EUR", 4)},
			want:  []Debt{debt("bob", "alice", "EUR", 4), debt("alice", "bob", "USD", 10)},
		},
		{
			name: "sorted deterministically",
			debts: []Debt{
				debt("dave", "carol", "USD", 7),
				debt("alice", "dave", "USD", 2),
				debt("bob", "alice", "USD", 9),
			},
			want: []Debt{
				debt("alice", "dave", "USD", 2),
				debt("bob", "alice", "USD", 9),
				debt("dave", "carol", "USD", 7),
			},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(test.want, NetDebts(test.debts)); diff != "" {
				t.Errorf("NetDebts() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestSimplifyDebts(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		nets     map[PersonID]int64
		currency Currency
		want     []Debt
	}{
		{
			name:     "four person chain",
			nets:     map[PersonID]int64{"alice": -10, "bob": 0, "carol": 0, "dave": 10},
			currency: "USD",
			want:     []Debt{debt("alice", "dave", "USD", 10)},
		},
		{
			name:     "ties go to lower person id",
			nets:     map[PersonID]int64{"bob": -10, "alice": -10, "dave": 10, "carol": 10},
			currency: "USD",
			want:     []Debt{debt("alice", "carol", "USD", 10), debt("bob", "dave", "USD", 10)},
		},
		{
			name:     "reselects the largest sides after a partial payment",
			nets:     map[PersonID]int64{"alice": -7, "bob": -3, "carol": 4, "dave": 6},
			currency: "EUR",
			want:     []Debt{debt("alice", "dave", "EUR", 6), debt("bob", "carol", "EUR", 3), debt("alice", "carol", "EUR", 1)},
		},
		{
			name:     "unbalanced nets leave the remainder alone",
			nets:     map[PersonID]int64{"alice": -5, "bob": 3},
			currency: "USD",
			want:     []Debt{debt("alice", "bob", "USD", 3)},
		},
		{
			name:     "all zero",
			nets:     map[PersonID]int64{"alice": 0, "bob": 0},
			currency: "USD",
			want:     nil,
		},
		{
			name:     "empty",
			nets:     nil,
			currency: "USD",
			want:     nil,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(test.want, SimplifyDebts(test.nets, test.currency)); diff != "" {
				t.Errorf("SimplifyDebts() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestGroupDebts(t *testing.T) {
	t.Parallel()

	chain := []Entry{
		entry("one", "g1", "USD", []split.Payer{payer("bob", 1000)}, []split.Share{share("alice", 1000)}),
		entry("two", "g1", "USD", []split.Payer{payer("carol", 1000)}, []split.Share{share("bob", 1000)}),
		entry("three", "g1", "USD", []split.Payer{payer("dave", 1000)}, []split.Share{share("carol", 1000)}),
	}
	tests := []struct {
		name     string
		entries  []Entry
		simplify bool
		want     []Debt
	}{
		{
			name:     "simplified chain",
			entries:  chain,
			simplify: true,
			want:     []Debt{debt("alice", "dave", "USD", 1000)},
		},
		{
			name:     "pairwise chain",
			entries:  chain,
			simplify: false,
			want: []Debt{
				debt("alice", "bob", "USD", 1000),
				debt("bob", "carol", "USD", 1000),
				debt("carol", "dave", "USD", 1000),
			},
		},
		{
			name: "simplifies each currency",
			entries: []Entry{
				entry("usd", "g1", "USD", []split.Payer{payer("bob", 1000)}, []split.Share{share("alice", 1000)}),
				entry("eur", "g1", "EUR", []split.Payer{payer("carol", 500)}, []split.Share{share("alice", 500)}),
			},
			simplify: true,
			want:     []Debt{debt("alice", "carol", "EUR", 500), debt("alice", "bob", "USD", 1000)},
		},
		{
			name: "pairwise debts net",
			entries: []Entry{
				entry("one", "g1", "USD", []split.Payer{payer("alice", 1000)}, []split.Share{share("bob", 1000)}),
				entry("two", "g1", "USD", []split.Payer{payer("bob", 400)}, []split.Share{share("alice", 400)}),
			},
			simplify: false,
			want:     []Debt{debt("bob", "alice", "USD", 600)},
		},
		{
			name:     "empty",
			entries:  nil,
			simplify: true,
			want:     nil,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(test.want, GroupDebts(test.entries, test.simplify)); diff != "" {
				t.Errorf("GroupDebts() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestFriendBalances(t *testing.T) {
	t.Parallel()

	entries := []Entry{
		entry("g1-one", "g1", "USD", []split.Payer{payer("bob", 1000)}, []split.Share{share("alice", 1000)}),
		entry("g1-two", "g1", "USD", []split.Payer{payer("carol", 1000)}, []split.Share{share("bob", 1000)}),
		entry("g1-three", "g1", "USD", []split.Payer{payer("dave", 1000)}, []split.Share{share("carol", 1000)}),
		entry("g2", "g2", "USD", []split.Payer{payer("bob", 2000)}, []split.Share{share("alice", 1000), share("bob", 1000)}),
		entry("g3", "g3", "USD", []split.Payer{payer("carol", 400)}, []split.Share{share("alice", 200), share("carol", 200)}),
		entry("direct-usd", "", "USD", []split.Payer{payer("alice", 3000)}, []split.Share{share("alice", 1000), share("bob", 1000), share("charlie", 1000)}),
		entry("direct-eur", "", "EUR", []split.Payer{payer("alice", 500)}, []split.Share{share("alice", 250), share("bob", 250)}),
	}
	want := []FriendBalance{
		{PersonID: "bob", Currency: "EUR", TotalMinor: 250, DirectMinor: 250},
		{
			PersonID:    "bob",
			Currency:    "USD",
			TotalMinor:  0,
			Groups:      []GroupBalance{{GroupID: "g2", AmountMinor: -1000}},
			DirectMinor: 1000,
		},
		{
			PersonID:    "carol",
			Currency:    "USD",
			TotalMinor:  -200,
			Groups:      []GroupBalance{{GroupID: "g3", AmountMinor: -200}},
			DirectMinor: 0,
		},
		{
			PersonID:    "charlie",
			Currency:    "USD",
			TotalMinor:  1000,
			Groups:      nil,
			DirectMinor: 1000,
		},
		{
			PersonID:    "dave",
			Currency:    "USD",
			TotalMinor:  -1000,
			Groups:      []GroupBalance{{GroupID: "g1", AmountMinor: -1000}},
			DirectMinor: 0,
		},
	}
	got := FriendBalances("alice", entries, map[GroupID]bool{"g1": true, "g2": false})
	if diff := cmp.Diff(want, got); diff != "" {
		t.Errorf("FriendBalances() mismatch (-want +got):\n%s", diff)
	}
	assertFriendInvariant(t, "alice", entries, map[GroupID]bool{"g1": true, "g2": false})
}

func assertFriendInvariant(t *testing.T, me PersonID, entries []Entry, simplify map[GroupID]bool) {
	t.Helper()

	nets := Nets(entries)
	sums := make(map[Currency]int64)
	for _, friend := range FriendBalances(me, entries, simplify) {
		sums[friend.Currency] += friend.TotalMinor
	}
	for currency, byPerson := range nets {
		if sums[currency] != byPerson[me] {
			t.Errorf("friend sum for %s %s = %d, net = %d", me, currency, sums[currency], byPerson[me])
		}
	}
}

func TestControlledMatrix(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		rows []int64
		cols []int64
		want [][]int64
	}{
		{
			name: "single payer",
			rows: []int64{400, 300, 300},
			cols: []int64{1000},
			want: [][]int64{{400}, {300}, {300}},
		},
		{
			name: "ties go to lower indexes",
			rows: []int64{1, 1, 1},
			cols: []int64{1, 1, 1},
			want: [][]int64{{1, 0, 0}, {0, 1, 0}, {0, 0, 1}},
		},
		{
			name: "exact proportions",
			rows: []int64{3, 3, 3},
			cols: []int64{3, 3, 3},
			want: [][]int64{{1, 1, 1}, {1, 1, 1}, {1, 1, 1}},
		},
		{
			name: "two by two",
			rows: []int64{1, 1},
			cols: []int64{1, 1},
			want: [][]int64{{1, 0}, {0, 1}},
		},
		{
			name: "augmenting pass",
			rows: []int64{2, 2, 2},
			cols: []int64{2, 2, 2},
			want: [][]int64{{0, 1, 1}, {1, 1, 0}, {1, 0, 1}},
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got := controlledMatrix(test.rows, test.cols)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("controlledMatrix() mismatch (-want +got):\n%s", diff)
			}
			if diff := cmp.Diff(got, controlledMatrix(test.rows, test.cols)); diff != "" {
				t.Errorf("controlledMatrix() is not deterministic:\n%s", diff)
			}
		})
	}
}
