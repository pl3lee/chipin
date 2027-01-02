package split_test

import (
	"errors"
	"fmt"
	"math/big"
	"strconv"
	"testing"

	"github.com/google/go-cmp/cmp"
	"pgregory.net/rapid"

	"github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/pl3lee/chipin/api/internal/domain/split/splittest"
)

const maxTotal = 1_000_000_000

func drawWeights(t *rapid.T) []split.Weight {
	people := splittest.DrawPeople(t, 1)
	weights := make([]split.Weight, len(people))
	for i, person := range people {
		value := rapid.Int64Range(0, 1_000_000).Draw(t, "weight")
		if i == 0 {
			value++
		}
		weights[i] = split.Weight{PersonID: person, Value: big.NewRat(value, 10_000)}
	}
	return weights
}

func drawInput(t *rapid.T, method split.Method) split.Input {
	people := splittest.DrawPeople(t, 1)
	input := split.Input{Currency: "USD", Method: method}
	if method == split.MethodItemized {
		drawItems(t, &input, people)
	} else {
		input.Total = rapid.Int64Range(1, maxTotal).Draw(t, "total")
		input.Participants = drawParticipants(t, method, input.Total, people)
	}
	input.Payers = splittest.DrawPayers(t, input.Total, people)
	return input
}

func drawItems(t *rapid.T, input *split.Input, people []split.PersonID) {
	input.AllowUnclaimed = true
	input.ExtrasMinor = rapid.Int64Range(0, 100_000).Draw(t, "extras")
	input.Total = input.ExtrasMinor
	for i := range rapid.IntRange(1, 5).Draw(t, "itemCount") {
		assigned := rapid.IntRange(0, len(people)).Draw(t, "assigned")
		item := split.Item{
			Name:        fmt.Sprintf("item-%d", i),
			AmountMinor: rapid.Int64Range(1, 100_000).Draw(t, "itemAmount"),
			PersonIDs:   rapid.Permutation(people).Draw(t, "assignees")[:assigned],
		}
		input.Items = append(input.Items, item)
		input.Total += item.AmountMinor
	}
}

func drawParticipants(t *rapid.T, method split.Method, total int64, people []split.PersonID) []split.Participant {
	participants := make([]split.Participant, len(people))
	for i, person := range people {
		participants[i].PersonID = person
	}
	switch method {
	case split.MethodExact:
		for i, amount := range splittest.DrawComposition(t, total, len(people)) {
			participants[i].Value = strconv.FormatInt(amount, 10)
		}
	case split.MethodPercent:
		for i, units := range splittest.DrawComposition(t, 1_000_000, len(people)) {
			participants[i].Value = fmt.Sprintf("%d.%04d", units/10_000, units%10_000)
		}
	case split.MethodShares:
		for i := range participants {
			units := rapid.Int64Range(1, 10_000_000).Draw(t, "shares")
			participants[i].Value = fmt.Sprintf("%d.%04d", units/10_000, units%10_000)
		}
	case split.MethodAdjustment:
		base := rapid.Int64Range(0, total).Draw(t, "base")
		for i, amount := range splittest.DrawComposition(t, total-base, len(people)) {
			participants[i].Value = strconv.FormatInt(amount, 10)
		}
	}
	return participants
}

func eachMethod(t *testing.T, property func(*rapid.T, split.Method)) {
	t.Helper()
	for _, method := range []split.Method{
		split.MethodEqual, split.MethodExact, split.MethodPercent,
		split.MethodShares, split.MethodAdjustment, split.MethodItemized,
	} {
		t.Run(string(method), func(t *testing.T) {
			t.Parallel()
			rapid.Check(t, func(t *rapid.T) { property(t, method) })
		})
	}
}

func compute(t *rapid.T, input split.Input) []split.Share {
	result, err := split.Compute(input)
	if err != nil {
		t.Fatalf("Compute() error: %v", err)
	}
	return result.Shares
}

func TestAllocateProperties(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		total := rapid.Int64().Draw(t, "total")
		weights := drawWeights(t)
		got, err := split.Allocate(total, weights)
		if err != nil {
			t.Fatalf("Allocate() error: %v", err)
		}

		weightSum := new(big.Rat)
		for _, weight := range weights {
			weightSum.Add(weightSum, weight.Value)
		}
		sum := new(big.Int)
		for i, amount := range got {
			sum.Add(sum, big.NewInt(amount))
			exact := new(big.Rat).SetInt64(total)
			exact.Mul(exact, weights[i].Value).Quo(exact, weightSum)
			off := new(big.Rat).Sub(new(big.Rat).SetInt64(amount), exact)
			if off.Abs(off).Cmp(big.NewRat(1, 1)) >= 0 {
				t.Fatalf("share %d = %d, a whole unit or more from %s", i, amount, exact.FloatString(4))
			}
			for j := range got {
				if total >= 0 && weights[i].Value.Cmp(weights[j].Value) > 0 && amount < got[j] {
					t.Fatalf("weight %s got %d, less than the %d of weight %s", weights[i].Value, amount, got[j], weights[j].Value)
				}
			}
		}
		if sum.Cmp(big.NewInt(total)) != 0 {
			t.Fatalf("Allocate() sums to %s, want %d", sum, total)
		}
	})
}

func TestComputeSharesAddUpToTotal(t *testing.T) {
	t.Parallel()

	eachMethod(t, func(t *rapid.T, method split.Method) {
		input := drawInput(t, method)
		var sum int64
		shares := compute(t, input)
		for i, share := range shares {
			sum += share.OwedMinor
			if share.OwedMinor <= 0 {
				t.Fatalf("share %v is not positive", share)
			}
			if i > 0 && shares[i-1].PersonID >= share.PersonID {
				t.Fatalf("shares are not sorted by distinct person: %v", shares)
			}
		}
		if sum != input.Total {
			t.Fatalf("shares sum to %d, want %d", sum, input.Total)
		}
	})
}

func TestComputeIgnoresInputOrder(t *testing.T) {
	t.Parallel()

	eachMethod(t, func(t *rapid.T, method split.Method) {
		input := drawInput(t, method)
		shuffled := input
		shuffled.Payers = rapid.Permutation(input.Payers).Draw(t, "shuffledPayers")
		if method == split.MethodItemized {
			shuffled.Items = rapid.Permutation(input.Items).Draw(t, "shuffledItems")
		} else {
			shuffled.Participants = rapid.Permutation(input.Participants).Draw(t, "shuffledParticipants")
		}
		if diff := cmp.Diff(compute(t, input), compute(t, shuffled)); diff != "" {
			t.Fatalf("shares depend on input order (-original +shuffled):\n%s", diff)
		}
	})
}

func TestComputeRejectsTotalsThatDoNotMatch(t *testing.T) {
	t.Parallel()

	wantErr := map[split.Method]error{
		split.MethodExact:    split.ErrExactTotal,
		split.MethodItemized: split.ErrItemTotal,
	}
	for method, want := range wantErr {
		t.Run(string(method), func(t *testing.T) {
			t.Parallel()
			rapid.Check(t, func(t *rapid.T) {
				input := drawInput(t, method)
				extra := rapid.Int64Range(1, maxTotal).Draw(t, "extra")
				input.Total += extra
				if _, err := split.Compute(input); !errors.Is(err, split.ErrPayerTotal) {
					t.Fatalf("Compute() with underpaid total error = %v, want %v", err, split.ErrPayerTotal)
				}
				input.Payers[0].PaidMinor += extra
				if _, err := split.Compute(input); !errors.Is(err, want) {
					t.Fatalf("Compute() with unassigned amount error = %v, want %v", err, want)
				}
			})
		})
	}
}

func TestComputeExactKeepsEveryAmount(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		input := drawInput(t, split.MethodExact)
		owed := make(map[split.PersonID]string)
		for _, share := range compute(t, input) {
			owed[share.PersonID] = strconv.FormatInt(share.OwedMinor, 10)
		}
		for _, participant := range input.Participants {
			got, ok := owed[participant.PersonID]
			if !ok {
				got = "0"
			}
			if got != participant.Value {
				t.Fatalf("%s owes %s, want %s", participant.PersonID, got, participant.Value)
			}
		}
	})
}

func TestComputeAdjustmentSplitsTheBaseEqually(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		people := splittest.DrawPeople(t, 1)
		total := rapid.Int64Range(1, maxTotal).Draw(t, "total")
		input := split.Input{
			Currency: "USD", Method: split.MethodAdjustment, Total: total,
			Payers: splittest.DrawPayers(t, total, people),
		}
		adjustments := make(map[split.PersonID]int64)
		base := total
		for _, person := range people {
			amount := rapid.Int64Range(-total, total).Draw(t, "adjustment")
			adjustments[person] = amount
			base -= amount
			input.Participants = append(input.Participants, split.Participant{PersonID: person, Value: strconv.FormatInt(amount, 10)})
		}

		result, err := split.Compute(input)
		if base < 0 {
			if !errors.Is(err, split.ErrAdjustmentsExceedTotal) {
				t.Fatalf("Compute() error = %v, want %v", err, split.ErrAdjustmentsExceedTotal)
			}
			return
		}
		each := base / int64(len(people))
		if err != nil {
			if !errors.Is(err, split.ErrNegativeShare) {
				t.Fatalf("Compute() error: %v", err)
			}
			for _, amount := range adjustments {
				if each+amount < 0 {
					return
				}
			}
			t.Fatalf("Compute() error = %v, but every share is non-negative", err)
		}
		owed := make(map[split.PersonID]int64)
		for _, share := range result.Shares {
			owed[share.PersonID] = share.OwedMinor
		}
		for person, amount := range adjustments {
			if part := owed[person] - amount; part != each && part != each+1 {
				t.Fatalf("%s has %d of the base, want %d or %d", person, part, each, each+1)
			}
		}
	})
}

func TestComputeUnclaimedItemsFallOnPayers(t *testing.T) {
	t.Parallel()

	rapid.Check(t, func(t *rapid.T) {
		input := drawInput(t, split.MethodItemized)
		for i := range input.Items {
			input.Items[i].PersonIDs = nil
		}
		paid := make(map[split.PersonID]bool)
		for _, payer := range input.Payers {
			paid[payer.PersonID] = true
		}
		for _, share := range compute(t, input) {
			if !paid[share.PersonID] {
				t.Fatalf("%s owes %d for unclaimed items without paying", share.PersonID, share.OwedMinor)
			}
		}
		input.AllowUnclaimed = false
		if _, err := split.Compute(input); !errors.Is(err, split.ErrItemNoPeople) {
			t.Fatalf("Compute() error = %v, want %v", err, split.ErrItemNoPeople)
		}
	})
}
