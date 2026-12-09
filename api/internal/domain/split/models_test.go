package split

import (
	"errors"
	"fmt"
	"math/big"
	"math/rand/v2"
	"slices"
	"strconv"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"

	"github.com/pl3lee/chipin/api/internal/domain/money"
)

func person(value string) Participant {
	return Participant{PersonID: PersonID(value)}
}

func personValue(value, input string) Participant {
	return Participant{PersonID: PersonID(value), Value: input}
}

func paid(value string, amount int64) Payer {
	return Payer{PersonID: PersonID(value), PaidMinor: amount}
}

func share(value string, amount int64) Share {
	return Share{PersonID: PersonID(value), OwedMinor: amount}
}

func weight(value string, numerator, denominator int64) Weight {
	return Weight{PersonID: PersonID(value), Value: big.NewRat(numerator, denominator)}
}

func input(total int64, method Method, participants []Participant, payers ...Payer) Input {
	return Input{
		Currency:     money.Currency("USD"),
		Total:        total,
		Method:       method,
		Participants: participants,
		Payers:       payers,
	}
}

func TestParseMethod(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		input   string
		want    Method
		wantErr error
	}{
		{name: "equal", input: "equal", want: MethodEqual},
		{name: "exact", input: "exact", want: MethodExact},
		{name: "percent", input: "percent", want: MethodPercent},
		{name: "shares", input: "shares", want: MethodShares},
		{name: "adjustment", input: "adjustment", want: MethodAdjustment},
		{name: "itemized", input: "itemized", want: MethodItemized},
		{name: "whitespace", input: " equal ", want: MethodEqual},
		{name: "unknown", input: "weighted", wantErr: ErrInvalidMethod},
		{name: "empty", input: "", wantErr: ErrInvalidMethod},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := ParseMethod(test.input)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("ParseMethod(%q) error = %v, want %v", test.input, err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("ParseMethod(%q) unexpected error: %v", test.input, err)
			}
			if got != test.want {
				t.Errorf("ParseMethod(%q) = %q, want %q", test.input, got, test.want)
			}
		})
	}
}

func TestAllocate(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		total   int64
		weights []Weight
		want    []int64
		wantErr error
	}{
		{
			name:    "equal thirds",
			total:   100,
			weights: []Weight{weight("alice", 1, 1), weight("bob", 1, 1), weight("carol", 1, 1)},
			want:    []int64{34, 33, 33},
		},
		{
			name:    "tie follows person id not input order",
			total:   100,
			weights: []Weight{weight("carol", 1, 1), weight("bob", 1, 1), weight("alice", 1, 1)},
			want:    []int64{33, 33, 34},
		},
		{
			name:    "two to one",
			total:   100,
			weights: []Weight{weight("alice", 1, 1), weight("bob", 2, 1)},
			want:    []int64{33, 67},
		},
		{
			name:    "small tie",
			total:   10,
			weights: []Weight{weight("alice", 1, 1), weight("bob", 1, 1), weight("carol", 1, 1)},
			want:    []int64{4, 3, 3},
		},
		{
			name:    "percent weights",
			total:   100,
			weights: []Weight{weight("alice", 333333, 1000000), weight("bob", 333333, 1000000), weight("carol", 333334, 1000000)},
			want:    []int64{33, 33, 34},
		},
		{
			name:    "zero total",
			total:   0,
			weights: []Weight{weight("alice", 1, 1), weight("bob", 2, 1)},
			want:    []int64{0, 0},
		},
		{
			name:    "zero total with zero weights",
			total:   0,
			weights: []Weight{weight("alice", 0, 1), weight("bob", 0, 1)},
			want:    []int64{0, 0},
		},
		{
			name:    "negative total",
			total:   -100,
			weights: []Weight{weight("alice", 1, 1), weight("bob", 1, 1), weight("carol", 1, 1)},
			want:    []int64{-34, -33, -33},
		},
		{
			name:    "minimum total",
			total:   -1 << 63,
			weights: []Weight{weight("alice", 1, 1)},
			want:    []int64{-1 << 63},
		},
		{
			name:    "no weights",
			total:   100,
			weights: nil,
			wantErr: ErrNoWeights,
		},
		{
			name:    "nil weight",
			total:   100,
			weights: []Weight{{PersonID: "alice"}},
			wantErr: ErrInvalidWeight,
		},
		{
			name:    "negative weight",
			total:   100,
			weights: []Weight{weight("alice", -1, 1), weight("bob", 2, 1)},
			wantErr: ErrNegativeWeight,
		},
		{
			name:    "zero weights for nonzero total",
			total:   100,
			weights: []Weight{weight("alice", 0, 1), weight("bob", 0, 1)},
			wantErr: ErrZeroWeights,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := Allocate(test.total, test.weights)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("Allocate() error = %v, want %v", err, test.wantErr)
				}
				return
			}
			if err != nil {
				t.Fatalf("Allocate() unexpected error: %v", err)
			}
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("Allocate() mismatch (-want +got):\n%s", diff)
			}
			var sum int64
			for _, amount := range got {
				sum += amount
			}
			if sum != test.total {
				t.Errorf("Allocate() sum = %d, want %d", sum, test.total)
			}
		})
	}
}

func TestAllocateRandomSumsToTotal(t *testing.T) {
	t.Parallel()

	random := rand.New(rand.NewPCG(11, 29))
	for iteration := 0; iteration < 500; iteration++ {
		count := random.IntN(6) + 1
		total := int64(random.Int64N(4_000_001)) - 2_000_000
		weights := make([]Weight, count)
		for i := range weights {
			weights[i] = weight(fmt.Sprintf("person-%02d", i), int64(random.IntN(1000)+1), 1)
		}
		got, err := Allocate(total, weights)
		if err != nil {
			t.Fatalf("Allocate(%d, %d weights) error: %v", total, count, err)
		}
		var sum int64
		for _, amount := range got {
			sum += amount
		}
		if sum != total {
			t.Fatalf("Allocate(%d, %d weights) sum = %d", total, count, sum)
		}
	}
}

func TestCompute(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name        string
		input       Input
		want        []Share
		wantErr     error
		wantMessage string
	}{
		{
			name:  "equal",
			input: input(8420, MethodEqual, []Participant{person("alice"), person("bob"), person("carol")}, paid("alice", 8420)),
			want:  []Share{share("alice", 2807), share("bob", 2807), share("carol", 2806)},
		},
		{
			name: "equal yen",
			input: Input{
				Currency:     money.Currency("JPY"),
				Total:        1200,
				Method:       MethodEqual,
				Participants: []Participant{person("alice"), person("bob"), person("carol")},
				Payers:       []Payer{paid("alice", 1200)},
			},
			want: []Share{share("alice", 400), share("bob", 400), share("carol", 400)},
		},
		{
			name: "equal three decimal currency",
			input: Input{
				Currency:     money.Currency("KWD"),
				Total:        1000,
				Method:       MethodEqual,
				Participants: []Participant{person("alice"), person("bob"), person("carol")},
				Payers:       []Payer{paid("alice", 1000)},
			},
			want: []Share{share("alice", 334), share("bob", 333), share("carol", 333)},
		},
		{
			name:  "exact",
			input: input(8420, MethodExact, []Participant{personValue("alice", "5000"), personValue("bob", "3420")}, paid("alice", 8420)),
			want:  []Share{share("alice", 5000), share("bob", 3420)},
		},
		{
			name:  "exact drops zero row",
			input: input(100, MethodExact, []Participant{personValue("alice", "100"), personValue("bob", "0")}, paid("alice", 100)),
			want:  []Share{share("alice", 100)},
		},
		{
			name: "percent",
			input: input(8420, MethodPercent, []Participant{
				personValue("alice", "33.3333"),
				personValue("bob", "33.3333"),
				personValue("carol", "33.3334"),
			}, paid("alice", 8420)),
			want: []Share{share("alice", 2807), share("bob", 2806), share("carol", 2807)},
		},
		{
			name: "shares",
			input: input(8420, MethodShares, []Participant{
				personValue("alice", "2"),
				personValue("bob", "1"),
				personValue("carol", "1"),
			}, paid("alice", 8420)),
			want: []Share{share("alice", 4210), share("bob", 2105), share("carol", 2105)},
		},
		{
			name: "adjustment",
			input: input(10000, MethodAdjustment, []Participant{
				personValue("alice", "-1000"),
				personValue("bob", "500"),
				personValue("carol", "0"),
			}, paid("alice", 10000)),
			want: []Share{share("alice", 2500), share("bob", 4000), share("carol", 3500)},
		},
		{
			name: "itemized with extras",
			input: Input{
				Currency: money.Currency("USD"),
				Total:    5120,
				Method:   MethodItemized,
				Items: []Item{
					{Name: "Pasta", AmountMinor: 2400, PersonIDs: []PersonID{"alice", "bob"}},
					{Name: "Wine", AmountMinor: 1200, PersonIDs: []PersonID{"alice"}},
					{Name: "Dessert", AmountMinor: 900, PersonIDs: []PersonID{"bob", "carol"}},
				},
				ExtrasMinor: 620,
				Payers:      []Payer{paid("alice", 5120)},
			},
			want: []Share{share("alice", 2731), share("bob", 1877), share("carol", 512)},
		},
		{
			name: "itemized deduplicates assignees",
			input: Input{
				Currency:     money.Currency("USD"),
				Total:        100,
				Method:       MethodItemized,
				Participants: []Participant{person("carol")},
				Items:        []Item{{Name: "Snack", AmountMinor: 100, PersonIDs: []PersonID{"alice", "alice", "bob"}}},
				Payers:       []Payer{paid("alice", 100)},
			},
			want: []Share{share("alice", 50), share("bob", 50)},
		},
		{
			name:  "multiple payers",
			input: input(8420, MethodEqual, []Participant{person("alice"), person("bob"), person("carol")}, paid("alice", 4000), paid("bob", 4420)),
			want:  []Share{share("alice", 2807), share("bob", 2807), share("carol", 2806)},
		},
		{
			name:  "payment shape",
			input: input(1000, MethodExact, []Participant{personValue("bob", "1000")}, paid("alice", 1000)),
			want:  []Share{share("bob", 1000)},
		},
		{
			name:    "total must be positive",
			input:   input(0, MethodEqual, []Participant{person("alice")}, paid("alice", 1)),
			wantErr: ErrInvalidTotal,
		},
		{
			name:    "negative total",
			input:   input(-100, MethodEqual, []Participant{person("alice")}, paid("alice", 1)),
			wantErr: ErrInvalidTotal,
		},
		{
			name:    "unknown method",
			input:   input(100, Method("bogus"), []Participant{person("alice")}, paid("alice", 100)),
			wantErr: ErrInvalidMethod,
		},
		{
			name:    "no payers",
			input:   input(100, MethodEqual, []Participant{person("alice")}),
			wantErr: ErrNoPayers,
		},
		{
			name:    "duplicate payer",
			input:   input(100, MethodEqual, []Participant{person("alice")}, paid("alice", 50), paid("alice", 50)),
			wantErr: ErrDuplicatePayer,
		},
		{
			name:    "non positive payer amount",
			input:   input(100, MethodEqual, []Participant{person("alice")}, paid("alice", 0)),
			wantErr: ErrInvalidPayerAmount,
		},
		{
			name:        "payers underpay",
			input:       input(8420, MethodEqual, []Participant{person("alice")}, paid("alice", 8000)),
			wantErr:     ErrPayerTotal,
			wantMessage: "payers paid 80.00, total is 84.20",
		},
		{
			name:        "payers overpay",
			input:       input(8420, MethodEqual, []Participant{person("alice")}, paid("alice", 9000)),
			wantErr:     ErrPayerTotal,
			wantMessage: "payers paid 90.00, total is 84.20",
		},
		{
			name:    "no participants",
			input:   input(100, MethodEqual, nil, paid("alice", 100)),
			wantErr: ErrNoParticipants,
		},
		{
			name:        "duplicate participant",
			input:       input(100, MethodEqual, []Participant{person("alice"), person("alice")}, paid("alice", 100)),
			wantErr:     ErrDuplicateParticipant,
			wantMessage: "duplicate participant",
		},
		{
			name:        "exact sum mismatch",
			input:       input(8420, MethodExact, []Participant{personValue("alice", "5000"), personValue("bob", "3000")}, paid("alice", 8420)),
			wantErr:     ErrExactTotal,
			wantMessage: "exact amounts add up to 80.00, total is 84.20",
		},
		{
			name:        "exact negative amount",
			input:       input(100, MethodExact, []Participant{personValue("alice", "150"), personValue("bob", "-50")}, paid("alice", 100)),
			wantErr:     ErrNegativeShare,
			wantMessage: "negative share",
		},
		{
			name:    "exact fractional value",
			input:   input(100, MethodExact, []Participant{personValue("alice", "12.50")}, paid("alice", 100)),
			wantErr: ErrInvalidValue,
		},
		{
			name: "percent sum mismatch",
			input: input(100, MethodPercent, []Participant{
				personValue("alice", "50"),
				personValue("bob", "49.5"),
			}, paid("alice", 100)),
			wantErr:     ErrPercentTotal,
			wantMessage: "split percents add up to 99.5, not 100",
		},
		{
			name: "percent too precise",
			input: input(100, MethodPercent, []Participant{
				personValue("alice", "33.33333"),
				personValue("bob", "66.66667"),
			}, paid("alice", 100)),
			wantErr: ErrPercentValue,
		},
		{
			name: "percent negative",
			input: input(100, MethodPercent, []Participant{
				personValue("alice", "-1"),
				personValue("bob", "101"),
			}, paid("alice", 100)),
			wantErr: ErrPercentValue,
		},
		{
			name: "shares zero",
			input: input(100, MethodShares, []Participant{
				personValue("alice", "0"),
				personValue("bob", "1"),
			}, paid("alice", 100)),
			wantErr: ErrShareWeight,
		},
		{
			name: "shares negative",
			input: input(100, MethodShares, []Participant{
				personValue("alice", "-1"),
				personValue("bob", "2"),
			}, paid("alice", 100)),
			wantErr: ErrShareWeight,
		},
		{
			name: "shares too precise",
			input: input(100, MethodShares, []Participant{
				personValue("alice", "1.00001"),
				personValue("bob", "2"),
			}, paid("alice", 100)),
			wantErr: ErrShareWeight,
		},
		{
			name: "adjustments exceed total",
			input: input(1000, MethodAdjustment, []Participant{
				personValue("alice", "600"),
				personValue("bob", "600"),
			}, paid("alice", 1000)),
			wantErr:     ErrAdjustmentsExceedTotal,
			wantMessage: "adjustments exceed the total",
		},
		{
			name: "adjustment makes a share negative",
			input: input(100, MethodAdjustment, []Participant{
				personValue("alice", "-80"),
				personValue("bob", "0"),
				personValue("carol", "0"),
			}, paid("alice", 100)),
			wantErr:     ErrNegativeShare,
			wantMessage: "negative share",
		},
		{
			name:    "adjustment fractional value",
			input:   input(100, MethodAdjustment, []Participant{personValue("alice", "12.5")}, paid("alice", 100)),
			wantErr: ErrInvalidValue,
		},
		{
			name: "item without people",
			input: Input{
				Currency: money.Currency("USD"),
				Total:    100,
				Method:   MethodItemized,
				Items:    []Item{{Name: "Pasta", AmountMinor: 100}},
				Payers:   []Payer{paid("alice", 100)},
			},
			wantErr:     ErrItemNoPeople,
			wantMessage: "item \"Pasta\" has no people",
		},
		{
			name: "items and extras mismatch",
			input: Input{
				Currency:    money.Currency("USD"),
				Total:       8420,
				Method:      MethodItemized,
				Items:       []Item{{Name: "Pasta", AmountMinor: 7800, PersonIDs: []PersonID{"alice"}}},
				ExtrasMinor: 600,
				Payers:      []Payer{paid("alice", 8420)},
			},
			wantErr:     ErrItemTotal,
			wantMessage: "items and extras add up to 84.00, total is 84.20",
		},
		{
			name: "item amount must be positive",
			input: Input{
				Currency: money.Currency("USD"),
				Total:    100,
				Method:   MethodItemized,
				Items:    []Item{{Name: "Pasta", AmountMinor: 0, PersonIDs: []PersonID{"alice"}}},
				Payers:   []Payer{paid("alice", 100)},
			},
			wantErr: ErrInvalidItemAmount,
		},
		{
			name: "extras must not be negative",
			input: Input{
				Currency:    money.Currency("USD"),
				Total:       90,
				Method:      MethodItemized,
				Items:       []Item{{Name: "Pasta", AmountMinor: 100, PersonIDs: []PersonID{"alice"}}},
				ExtrasMinor: -10,
				Payers:      []Payer{paid("alice", 90)},
			},
			wantErr: ErrInvalidExtras,
		},
		{
			name: "itemized with no items",
			input: Input{
				Currency:    money.Currency("USD"),
				Total:       100,
				Method:      MethodItemized,
				ExtrasMinor: 100,
				Payers:      []Payer{paid("alice", 100)},
			},
			wantErr: ErrNoParticipants,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := Compute(test.input)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("Compute() error = %v, want %v", err, test.wantErr)
				}
				if test.wantMessage != "" && !strings.Contains(err.Error(), test.wantMessage) {
					t.Errorf("Compute() error = %q, want it to contain %q", err, test.wantMessage)
				}
				return
			}
			if err != nil {
				t.Fatalf("Compute() unexpected error: %v", err)
			}
			if diff := cmp.Diff(test.want, got.Shares); diff != "" {
				t.Errorf("Compute() mismatch (-want +got):\n%s", diff)
			}
			var sum int64
			for _, entry := range got.Shares {
				sum += entry.OwedMinor
			}
			if sum != test.input.Total {
				t.Errorf("Compute() shares sum = %d, want %d", sum, test.input.Total)
			}
		})
	}
}

func TestComputeUnclaimedItemized(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name        string
		input       Input
		want        []Share
		wantErr     error
		wantMessage string
	}{
		{
			name: "the only payer carries the line",
			input: Input{
				Currency:       money.Currency("USD"),
				Total:          1000,
				Method:         MethodItemized,
				AllowUnclaimed: true,
				Items:          []Item{{Name: "Pasta", AmountMinor: 1000}},
				Payers:         []Payer{paid("alice", 1000)},
			},
			want: []Share{share("alice", 1000)},
		},
		{
			name: "two payers carry it in proportion with a remainder",
			input: Input{
				Currency:       money.Currency("USD"),
				Total:          100,
				Method:         MethodItemized,
				AllowUnclaimed: true,
				Items:          []Item{{Name: "Pasta", AmountMinor: 70}},
				ExtrasMinor:    30,
				Payers:         []Payer{paid("alice", 33), paid("bob", 67)},
			},
			want: []Share{share("alice", 33), share("bob", 67)},
		},
		{
			name: "extras are spread over the subtotals an unclaimed line made",
			input: Input{
				Currency:       money.Currency("USD"),
				Total:          1100,
				Method:         MethodItemized,
				AllowUnclaimed: true,
				Items: []Item{
					{Name: "Pasta", AmountMinor: 400, PersonIDs: []PersonID{"bob"}},
					{Name: "Wine", AmountMinor: 600},
				},
				ExtrasMinor: 100,
				Payers:      []Payer{paid("alice", 1100)},
			},
			want: []Share{share("alice", 660), share("bob", 440)},
		},
		{
			name: "a line with no people fails without the flag",
			input: Input{
				Currency: money.Currency("USD"),
				Total:    100,
				Method:   MethodItemized,
				Items:    []Item{{Name: "Wine", AmountMinor: 100}},
				Payers:   []Payer{paid("alice", 100)},
			},
			wantErr:     ErrItemNoPeople,
			wantMessage: "item \"Wine\" has no people",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := Compute(test.input)
			if test.wantErr != nil {
				if !errors.Is(err, test.wantErr) {
					t.Fatalf("Compute() error = %v, want %v", err, test.wantErr)
				}
				if test.wantMessage != "" && !strings.Contains(err.Error(), test.wantMessage) {
					t.Errorf("Compute() error = %q, want it to contain %q", err, test.wantMessage)
				}
				return
			}
			if err != nil {
				t.Fatalf("Compute() unexpected error: %v", err)
			}
			if diff := cmp.Diff(test.want, got.Shares); diff != "" {
				t.Errorf("Compute() mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestComputeRandomSumsToTotal(t *testing.T) {
	t.Parallel()

	people := []PersonID{"alice", "bob", "carol", "dave", "erin"}
	methods := []Method{MethodEqual, MethodExact, MethodPercent, MethodShares, MethodAdjustment, MethodItemized}
	random := rand.New(rand.NewPCG(7, 13))
	for iteration := 0; iteration < 200; iteration++ {
		method := methods[random.IntN(len(methods))]
		var (
			total        int64
			participants []Participant
			items        []Item
			extras       int64
		)
		switch method {
		case MethodItemized:
			count := random.IntN(3) + 1
			for i := 0; i < count; i++ {
				amount := int64(random.IntN(10_000) + 1)
				items = append(items, Item{
					Name:        fmt.Sprintf("item-%d", i),
					AmountMinor: amount,
					PersonIDs:   randomPeople(random, people),
				})
				total += amount
			}
			extras = int64(random.IntN(5_000))
			total += extras
		default:
			total = int64(random.IntN(50_000) + 5)
			participants = make([]Participant, 0, len(people))
			for _, personID := range randomPeople(random, people) {
				participants = append(participants, Participant{PersonID: personID})
			}
			switch method {
			case MethodExact:
				amounts := randomComposition(random, total, len(participants))
				for i := range participants {
					participants[i].Value = strconv.FormatInt(amounts[i], 10)
				}
			case MethodPercent:
				units := randomComposition(random, 1_000_000, len(participants))
				for i := range participants {
					participants[i].Value = fmt.Sprintf("%d.%04d", units[i]/10000, units[i]%10000)
				}
			case MethodShares:
				for i := range participants {
					participants[i].Value = strconv.FormatInt(int64(random.IntN(1000)+1), 10)
				}
			case MethodAdjustment:
				for i := range participants {
					participants[i].Value = "0"
				}
			}
		}
		payers := randomPayers(random, total, people)
		result, err := Compute(Input{
			Currency:     money.Currency("USD"),
			Total:        total,
			Method:       method,
			Participants: participants,
			Items:        items,
			ExtrasMinor:  extras,
			Payers:       payers,
		})
		if err != nil {
			t.Fatalf("iteration %d method %s: %v", iteration, method, err)
		}
		var sum int64
		for i, entry := range result.Shares {
			sum += entry.OwedMinor
			if entry.OwedMinor <= 0 {
				t.Fatalf("iteration %d: non-positive share %v", iteration, entry)
			}
			if i > 0 && result.Shares[i-1].PersonID >= entry.PersonID {
				t.Fatalf("iteration %d: shares not sorted: %v", iteration, result.Shares)
			}
		}
		if sum != total {
			t.Fatalf("iteration %d method %s: shares sum to %d, want %d", iteration, method, sum, total)
		}
	}
}

func randomPeople(random *rand.Rand, people []PersonID) []PersonID {
	permutation := random.Perm(len(people))
	count := random.IntN(len(people)) + 1
	result := make([]PersonID, count)
	for i := 0; i < count; i++ {
		result[i] = people[permutation[i]]
	}
	slices.Sort(result)
	return result
}

func randomComposition(random *rand.Rand, total int64, parts int) []int64 {
	result := make([]int64, parts)
	remaining := total
	for i := 0; i < parts-1; i++ {
		amount := int64(random.Int64N(remaining + 1))
		result[i] = amount
		remaining -= amount
	}
	result[parts-1] = remaining
	return result
}

func randomPayers(random *rand.Rand, total int64, people []PersonID) []Payer {
	permutation := random.Perm(len(people))
	count := random.IntN(min(3, len(people), int(total))) + 1
	payers := make([]Payer, count)
	remaining := total
	for i := 0; i < count; i++ {
		amount := remaining
		if i < count-1 {
			maxAmount := remaining - int64(count-i-1)
			amount = int64(random.Int64N(maxAmount)) + 1
		}
		remaining -= amount
		payers[i] = Payer{PersonID: people[permutation[i]], PaidMinor: amount}
	}
	return payers
}
