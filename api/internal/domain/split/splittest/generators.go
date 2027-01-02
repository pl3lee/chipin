// Package splittest draws valid split inputs for property tests.
package splittest

import (
	"fmt"

	"pgregory.net/rapid"

	"github.com/pl3lee/chipin/api/internal/domain/split"
)

const maxPeople = 6

// DrawPeople returns between atLeast and six distinct person ids in random order.
// The ids are UUID strings.
func DrawPeople(t *rapid.T, atLeast int) []split.PersonID {
	pool := make([]split.PersonID, maxPeople)
	for i := range pool {
		pool[i] = split.PersonID(fmt.Sprintf("0195df03-b401-7000-8000-%012d", i+1))
	}
	count := rapid.IntRange(atLeast, maxPeople).Draw(t, "personCount")
	return rapid.Permutation(pool).Draw(t, "people")[:count]
}

// DrawComposition returns parts non-negative amounts that add up to total.
func DrawComposition(t *rapid.T, total int64, parts int) []int64 {
	amounts := make([]int64, parts)
	remaining := total
	for i := range parts - 1 {
		amounts[i] = rapid.Int64Range(0, remaining).Draw(t, "part")
		remaining -= amounts[i]
	}
	amounts[parts-1] = remaining
	return amounts
}

// DrawPayers returns candidates who each paid something and together paid total.
// The total must be positive.
func DrawPayers(t *rapid.T, total int64, candidates []split.PersonID) []split.Payer {
	count := rapid.IntRange(1, int(min(total, int64(len(candidates))))).Draw(t, "payerCount")
	people := rapid.Permutation(candidates).Draw(t, "payers")[:count]
	extra := DrawComposition(t, total-int64(count), count)
	payers := make([]split.Payer, count)
	for i, person := range people {
		payers[i] = split.Payer{PersonID: person, PaidMinor: extra[i] + 1}
	}
	return payers
}
