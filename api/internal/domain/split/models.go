// Package split divides an expense total among people. Every function is pure:
// it validates its input, never reads a clock or a database, and returns typed
// sentinel errors from errors.go.
package split

import (
	"cmp"
	"fmt"
	"math"
	"math/big"
	"slices"
	"strconv"
	"strings"

	"github.com/pl3lee/chipin/api/internal/domain/money"
)

// PersonID identifies a person in split math. The API converts its UUIDs to
// their string form at the boundary so this package stays dependency free.
type PersonID string

type Method string

const (
	MethodEqual      Method = "equal"
	MethodExact      Method = "exact"
	MethodPercent    Method = "percent"
	MethodShares     Method = "shares"
	MethodAdjustment Method = "adjustment"
	MethodItemized   Method = "itemized"
)

func (m Method) Valid() bool {
	switch m {
	case MethodEqual, MethodExact, MethodPercent, MethodShares, MethodAdjustment, MethodItemized:
		return true
	default:
		return false
	}
}

func ParseMethod(raw string) (Method, error) {
	method := Method(strings.TrimSpace(raw))
	if !method.Valid() {
		return "", fmt.Errorf("%w: %q", ErrInvalidMethod, raw)
	}
	return method, nil
}

// Participant is one person taking part in a split. Value is the method's
// per-person input: minor units for exact and adjustment, a decimal for percent
// and shares, and empty for equal and itemized.
type Participant struct {
	PersonID PersonID
	Value    string
}

type Item struct {
	Name        string
	AmountMinor int64
	PersonIDs   []PersonID
}

type Payer struct {
	PersonID  PersonID
	PaidMinor int64
}

type Share struct {
	PersonID  PersonID
	OwedMinor int64
}

type Input struct {
	Currency     money.Currency
	Total        int64
	Method       Method
	Participants []Participant
	Items        []Item
	ExtrasMinor  int64
	Payers       []Payer
	// AllowUnclaimed shares an itemized line that names nobody over the payers,
	// weighted by what each paid, instead of failing with ErrItemNoPeople.
	AllowUnclaimed bool
}

// Result holds the computed shares sorted by person id with zero rows dropped.
type Result struct {
	Shares []Share
}

type Weight struct {
	PersonID PersonID
	Value    *big.Rat
}

func Compute(input Input) (Result, error) {
	if input.Total <= 0 {
		return Result{}, fmt.Errorf("%w must be positive, got %s", ErrInvalidTotal, formatMinor(input.Total, input.Currency))
	}
	if !input.Method.Valid() {
		return Result{}, fmt.Errorf("%w: %q", ErrInvalidMethod, input.Method)
	}
	if err := validatePayers(input); err != nil {
		return Result{}, err
	}
	var (
		owed map[PersonID]int64
		err  error
	)
	switch input.Method {
	case MethodEqual:
		owed, err = shareEqual(input)
	case MethodExact:
		owed, err = shareExact(input)
	case MethodPercent:
		owed, err = sharePercent(input)
	case MethodShares:
		owed, err = shareShares(input)
	case MethodAdjustment:
		owed, err = shareAdjustment(input)
	case MethodItemized:
		owed, err = shareItemized(input)
	}
	if err != nil {
		return Result{}, err
	}
	return Result{Shares: sortedShares(owed)}, nil
}

// Allocate divides total in proportion to weights with the largest-remainder
// method: floor every exact share, then give the leftover minor units to the
// largest fractional remainders, breaking ties by the lower person id. The
// output is aligned with weights and always sums to total.
func Allocate(total int64, weights []Weight) ([]int64, error) {
	if len(weights) == 0 {
		return nil, ErrNoWeights
	}
	values := make([]*big.Rat, len(weights))
	sum := new(big.Rat)
	for i, weight := range weights {
		if weight.Value == nil {
			return nil, fmt.Errorf("%w: %s has no value", ErrInvalidWeight, weight.PersonID)
		}
		if weight.Value.Sign() < 0 {
			return nil, fmt.Errorf("%w: %s has %s", ErrNegativeWeight, weight.PersonID, weight.Value.RatString())
		}
		value := new(big.Rat).Set(weight.Value)
		values[i] = value
		sum.Add(sum, value)
	}
	negative := total < 0
	var magnitude uint64
	if negative {
		magnitude = uint64(-(total + 1)) + 1
	} else {
		magnitude = uint64(total)
	}
	allocated := make([]int64, len(weights))
	if magnitude == 0 {
		return allocated, nil
	}
	if sum.Sign() == 0 {
		return nil, fmt.Errorf("%w add up to zero", ErrZeroWeights)
	}
	totalRat := new(big.Rat).SetInt(new(big.Int).SetUint64(magnitude))
	floors := make([]*big.Int, len(weights))
	remainders := make([]*big.Rat, len(weights))
	leftover := new(big.Int).SetUint64(magnitude)
	for i, value := range values {
		share := new(big.Rat).Mul(totalRat, value)
		share.Quo(share, sum)
		quotient := new(big.Int).Quo(share.Num(), share.Denom())
		remainder := new(big.Int).Rem(share.Num(), share.Denom())
		floors[i] = quotient
		remainders[i] = new(big.Rat).SetFrac(remainder, share.Denom())
		leftover.Sub(leftover, quotient)
	}
	order := make([]int, len(weights))
	for i := range order {
		order[i] = i
	}
	slices.SortStableFunc(order, func(a, b int) int {
		if c := remainders[b].Cmp(remainders[a]); c != 0 {
			return c
		}
		if c := strings.Compare(string(weights[a].PersonID), string(weights[b].PersonID)); c != 0 {
			return c
		}
		return a - b
	})
	extra := leftover.Int64()
	for i := int64(0); i < extra; i++ {
		floors[order[i]].Add(floors[order[i]], big.NewInt(1))
	}
	for i, floor := range floors {
		allocated[i] = signedMinor(floor, negative)
	}
	return allocated, nil
}

func validatePayers(input Input) error {
	if len(input.Payers) == 0 {
		return ErrNoPayers
	}
	seen := make(map[PersonID]struct{}, len(input.Payers))
	var paid int64
	for _, payer := range input.Payers {
		if _, ok := seen[payer.PersonID]; ok {
			return fmt.Errorf("%w: %s", ErrDuplicatePayer, payer.PersonID)
		}
		seen[payer.PersonID] = struct{}{}
		if payer.PaidMinor <= 0 {
			return fmt.Errorf("%w must be positive, got %s", ErrInvalidPayerAmount, formatMinor(payer.PaidMinor, input.Currency))
		}
		paid += payer.PaidMinor
	}
	if paid != input.Total {
		return fmt.Errorf("%w paid %s, total is %s", ErrPayerTotal, formatMinor(paid, input.Currency), formatMinor(input.Total, input.Currency))
	}
	return nil
}

func shareEqual(input Input) (map[PersonID]int64, error) {
	ids, err := participantIDs(input.Participants)
	if err != nil {
		return nil, err
	}
	amounts, err := Allocate(input.Total, equalWeights(ids))
	if err != nil {
		return nil, err
	}
	return amountsByID(ids, amounts), nil
}

func shareExact(input Input) (map[PersonID]int64, error) {
	ids, err := participantIDs(input.Participants)
	if err != nil {
		return nil, err
	}
	amounts := make([]int64, len(input.Participants))
	var sum int64
	for i, participant := range input.Participants {
		amount, err := parseMinor(participant.Value)
		if err != nil {
			return nil, err
		}
		if amount < 0 {
			return nil, fmt.Errorf("%w: %s owes %s", ErrNegativeShare, participant.PersonID, formatMinor(amount, input.Currency))
		}
		amounts[i] = amount
		sum += amount
	}
	if sum != input.Total {
		return nil, fmt.Errorf("%w add up to %s, total is %s", ErrExactTotal, formatMinor(sum, input.Currency), formatMinor(input.Total, input.Currency))
	}
	return amountsByID(ids, amounts), nil
}

func sharePercent(input Input) (map[PersonID]int64, error) {
	ids, err := participantIDs(input.Participants)
	if err != nil {
		return nil, err
	}
	values := make([]*big.Rat, len(input.Participants))
	total := new(big.Rat)
	for i, participant := range input.Participants {
		value, ok := parseDecimalRat(participant.Value, 4)
		if !ok || value.Sign() < 0 {
			return nil, fmt.Errorf("%w must be a non-negative decimal with at most 4 decimal places, got %q", ErrPercentValue, participant.Value)
		}
		values[i] = value
		total.Add(total, value)
	}
	if total.Cmp(big.NewRat(100, 1)) != 0 {
		return nil, fmt.Errorf("%w add up to %s, not 100", ErrPercentTotal, formatRat(total))
	}
	weights := make([]Weight, len(ids))
	for i, id := range ids {
		weights[i] = Weight{PersonID: id, Value: values[i]}
	}
	amounts, err := Allocate(input.Total, weights)
	if err != nil {
		return nil, err
	}
	return amountsByID(ids, amounts), nil
}

func shareShares(input Input) (map[PersonID]int64, error) {
	ids, err := participantIDs(input.Participants)
	if err != nil {
		return nil, err
	}
	weights := make([]Weight, len(input.Participants))
	for i, participant := range input.Participants {
		value, ok := parseDecimalRat(participant.Value, 4)
		if !ok || value.Sign() <= 0 {
			return nil, fmt.Errorf("%w must be a positive decimal with at most 4 decimal places, got %q", ErrShareWeight, participant.Value)
		}
		weights[i] = Weight{PersonID: ids[i], Value: value}
	}
	amounts, err := Allocate(input.Total, weights)
	if err != nil {
		return nil, err
	}
	return amountsByID(ids, amounts), nil
}

func shareAdjustment(input Input) (map[PersonID]int64, error) {
	ids, err := participantIDs(input.Participants)
	if err != nil {
		return nil, err
	}
	adjustments := make([]int64, len(input.Participants))
	var sum int64
	for i, participant := range input.Participants {
		amount, err := parseMinor(participant.Value)
		if err != nil {
			return nil, err
		}
		adjustments[i] = amount
		sum += amount
	}
	base := input.Total - sum
	if base < 0 {
		return nil, fmt.Errorf("%w: they add up to %s, total is %s", ErrAdjustmentsExceedTotal, formatMinor(sum, input.Currency), formatMinor(input.Total, input.Currency))
	}
	amounts, err := Allocate(base, equalWeights(ids))
	if err != nil {
		return nil, err
	}
	owed := make(map[PersonID]int64, len(ids))
	for i, id := range ids {
		amount := amounts[i] + adjustments[i]
		if amount < 0 {
			return nil, fmt.Errorf("%w: %s would owe %s", ErrNegativeShare, id, formatMinor(amount, input.Currency))
		}
		owed[id] = amount
	}
	return owed, nil
}

func shareItemized(input Input) (map[PersonID]int64, error) {
	if input.ExtrasMinor < 0 {
		return nil, fmt.Errorf("%w must not be negative, got %s", ErrInvalidExtras, formatMinor(input.ExtrasMinor, input.Currency))
	}
	subtotals := make(map[PersonID]int64)
	var itemsTotal int64
	for _, item := range input.Items {
		if item.AmountMinor <= 0 {
			return nil, fmt.Errorf("%w %q must be positive, got %s", ErrInvalidItemAmount, item.Name, formatMinor(item.AmountMinor, input.Currency))
		}
		assignees := uniquePersonIDs(item.PersonIDs)
		if len(assignees) == 0 {
			if !input.AllowUnclaimed {
				return nil, fmt.Errorf("%w %q has no people", ErrItemNoPeople, item.Name)
			}
			if err := allocateUnclaimed(input, item, subtotals); err != nil {
				return nil, err
			}
			itemsTotal += item.AmountMinor
			continue
		}
		amounts, err := Allocate(item.AmountMinor, equalWeights(assignees))
		if err != nil {
			return nil, err
		}
		for i, id := range assignees {
			subtotals[id] += amounts[i]
		}
		itemsTotal += item.AmountMinor
	}
	if itemsTotal+input.ExtrasMinor != input.Total {
		return nil, fmt.Errorf("%w add up to %s, total is %s", ErrItemTotal, formatMinor(itemsTotal+input.ExtrasMinor, input.Currency), formatMinor(input.Total, input.Currency))
	}
	people := make([]PersonID, 0, len(subtotals))
	for id := range subtotals {
		people = append(people, id)
	}
	slices.Sort(people)
	if len(people) == 0 {
		return nil, ErrNoParticipants
	}
	if input.ExtrasMinor > 0 {
		weights := make([]Weight, len(people))
		for i, id := range people {
			weights[i] = Weight{PersonID: id, Value: new(big.Rat).SetInt64(subtotals[id])}
		}
		extras, err := Allocate(input.ExtrasMinor, weights)
		if err != nil {
			return nil, err
		}
		for i, id := range people {
			subtotals[id] += extras[i]
		}
	}
	return subtotals, nil
}

// allocateUnclaimed puts a line nobody claimed on the payers in proportion to
// what each paid, so the payers carry it until someone claims it.
func allocateUnclaimed(input Input, item Item, subtotals map[PersonID]int64) error {
	weights := make([]Weight, 0, len(input.Payers))
	for _, payer := range input.Payers {
		weights = append(weights, Weight{PersonID: payer.PersonID, Value: new(big.Rat).SetInt64(payer.PaidMinor)})
	}
	amounts, err := Allocate(item.AmountMinor, weights)
	if err != nil {
		return err
	}
	for i, payer := range input.Payers {
		subtotals[payer.PersonID] += amounts[i]
	}

	return nil
}

func participantIDs(participants []Participant) ([]PersonID, error) {
	if len(participants) == 0 {
		return nil, ErrNoParticipants
	}
	ids := make([]PersonID, len(participants))
	seen := make(map[PersonID]struct{}, len(participants))
	for i, participant := range participants {
		if _, ok := seen[participant.PersonID]; ok {
			return nil, fmt.Errorf("%w: %s", ErrDuplicateParticipant, participant.PersonID)
		}
		seen[participant.PersonID] = struct{}{}
		ids[i] = participant.PersonID
	}
	return ids, nil
}

func equalWeights(ids []PersonID) []Weight {
	weights := make([]Weight, len(ids))
	for i, id := range ids {
		weights[i] = Weight{PersonID: id, Value: big.NewRat(1, 1)}
	}
	return weights
}

func amountsByID(ids []PersonID, amounts []int64) map[PersonID]int64 {
	owed := make(map[PersonID]int64, len(ids))
	for i, id := range ids {
		owed[id] = amounts[i]
	}
	return owed
}

func sortedShares(owed map[PersonID]int64) []Share {
	var shares []Share
	for id, amount := range owed {
		if amount == 0 {
			continue
		}
		shares = append(shares, Share{PersonID: id, OwedMinor: amount})
	}
	slices.SortFunc(shares, func(a, b Share) int {
		return cmp.Compare(string(a.PersonID), string(b.PersonID))
	})
	return shares
}

func uniquePersonIDs(ids []PersonID) []PersonID {
	seen := make(map[PersonID]struct{}, len(ids))
	unique := make([]PersonID, 0, len(ids))
	for _, id := range ids {
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		unique = append(unique, id)
	}
	return unique
}

func parseMinor(raw string) (int64, error) {
	amount, err := strconv.ParseInt(strings.TrimSpace(raw), 10, 64)
	if err != nil {
		return 0, fmt.Errorf("%w: %q is not a whole number of minor units", ErrInvalidValue, raw)
	}
	return amount, nil
}

func parseDecimalRat(raw string, maxDecimals int) (*big.Rat, bool) {
	text := strings.TrimSpace(raw)
	if text == "" {
		return nil, false
	}
	negative := false
	switch text[0] {
	case '-':
		negative = true
		text = text[1:]
	case '+':
		text = text[1:]
	}
	whole, fraction, hasFraction := strings.Cut(text, ".")
	if whole == "" && fraction == "" {
		return nil, false
	}
	if !digitsOnly(whole) {
		return nil, false
	}
	if hasFraction && (fraction == "" || !digitsOnly(fraction)) {
		return nil, false
	}
	if len(fraction) > maxDecimals {
		return nil, false
	}
	digits := whole + fraction
	value, ok := new(big.Int).SetString(digits, 10)
	if !ok {
		return nil, false
	}
	scale := new(big.Int).Exp(big.NewInt(10), big.NewInt(int64(len(fraction))), nil)
	rat := new(big.Rat).SetFrac(value, scale)
	if negative {
		rat.Neg(rat)
	}
	return rat, true
}

func formatRat(value *big.Rat) string {
	text := value.FloatString(4)
	text = strings.TrimRight(text, "0")
	return strings.TrimSuffix(text, ".")
}

func formatMinor(amount int64, currency money.Currency) string {
	return money.FormatDecimal(amount, currency)
}

func signedMinor(magnitude *big.Int, negative bool) int64 {
	value := magnitude.Uint64()
	if negative {
		if value == 1<<63 {
			return math.MinInt64
		}
		return -int64(value)
	}
	return int64(value)
}

func digitsOnly(value string) bool {
	for i := 0; i < len(value); i++ {
		if value[i] < '0' || value[i] > '9' {
			return false
		}
	}
	return true
}
