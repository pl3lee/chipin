// Package expense defines expenses and payments: what was paid, by whom, how
// the total is divided, and the recurring schedules that copy a template.
package expense

import (
	"fmt"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

const MaxDescriptionLength = 200

// ImportPeople holds the existing members to verify and the placeholders to
// create in the same transaction as a CSV import.
type ImportPeople struct {
	ExistingIDs  []uuid.UUID
	Placeholders []domainuser.User
}

// PaymentDescription is the description every payment is stored with. The web
// app renders payments from the payer and share people instead.
const PaymentDescription = "Payment"

type Kind string

const (
	KindExpense    Kind = "expense"
	KindPayment    Kind = "payment"
	KindConversion Kind = "conversion"
)

func (k Kind) Valid() bool {
	return k == KindExpense || k == KindPayment || k == KindConversion
}

func ParseKind(raw string) (Kind, error) {
	kind := Kind(strings.TrimSpace(raw))
	if !kind.Valid() {
		return "", fmt.Errorf("%w: %q", ErrInvalidKind, raw)
	}

	return kind, nil
}

type Repeat string

const (
	RepeatNone     Repeat = "none"
	RepeatWeekly   Repeat = "weekly"
	RepeatBiweekly Repeat = "biweekly"
	RepeatMonthly  Repeat = "monthly"
	RepeatYearly   Repeat = "yearly"
)

func (r Repeat) Valid() bool {
	switch r {
	case RepeatNone, RepeatWeekly, RepeatBiweekly, RepeatMonthly, RepeatYearly:
		return true
	default:
		return false
	}
}

func (r Repeat) Active() bool {
	return r.Valid() && r != RepeatNone
}

func ParseRepeat(raw string) (Repeat, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return RepeatNone, nil
	}
	repeat := Repeat(trimmed)
	if !repeat.Valid() {
		return "", fmt.Errorf("%w: %q", ErrInvalidRepeat, raw)
	}

	return repeat, nil
}

// Next returns the date one period after from. Monthly keeps the day of the
// month of from, clamped to the last day of a shorter month; yearly keeps the
// month and day, so February 29 becomes February 28 in a non-leap year.
func (r Repeat) Next(from time.Time) time.Time {
	date := time.Date(from.Year(), from.Month(), from.Day(), 0, 0, 0, 0, time.UTC)
	switch r {
	case RepeatWeekly:
		return date.AddDate(0, 0, 7)
	case RepeatBiweekly:
		return date.AddDate(0, 0, 14)
	case RepeatMonthly:
		month := date.Month() + 1
		return time.Date(date.Year(), month, min(date.Day(), daysInMonth(date.Year(), month)), 0, 0, 0, 0, time.UTC)
	case RepeatYearly:
		year := date.Year() + 1
		return time.Date(year, date.Month(), min(date.Day(), daysInMonth(year, date.Month())), 0, 0, 0, 0, time.UTC)
	default:
		return date
	}
}

func daysInMonth(year int, month time.Month) int {
	return time.Date(year, month+1, 0, 0, 0, 0, 0, time.UTC).Day()
}

type Payer struct {
	Person    domainuser.User
	PaidMinor int64
}

// Share is one person's part of the total. Value keeps what the person typed
// for the split method so the editor can round-trip it.
type Share struct {
	Person    domainuser.User
	OwedMinor int64
	Value     string
}

type Item struct {
	ID          uuid.UUID
	Name        string
	AmountMinor int64
	People      []domainuser.User
}

func (i Item) HasPerson(personID uuid.UUID) bool {
	for _, person := range i.People {
		if person.ID == personID {
			return true
		}
	}

	return false
}

// Converted is an expense total, my share of it and my effect on it in the
// viewer's default currency, converted at the quote date the FX gateway
// returned.
type Converted struct {
	Currency      domainmoney.Currency
	TotalMinor    int64
	MyShareMinor  int64
	MyEffectMinor int64
	RatesDate     string
}

type Expense struct {
	ID                         uuid.UUID
	Kind                       Kind
	GroupID                    uuid.UUID
	GroupName                  string
	Description                string
	Category                   domaincategory.ID
	Currency                   domainmoney.Currency
	TotalMinor                 int64
	SplitMethod                domainsplit.Method
	ExtrasMinor                int64
	Date                       time.Time
	Notes                      string
	ReceiptPath                string
	ReceiptContentType         string
	RecurringScheduleID        uuid.UUID
	ConversionID               uuid.UUID
	ConversionRatesDate        string
	Converted                  *Converted
	Repeat                     Repeat
	CommentCount               int
	MyEffectMinor              int64
	LetPeopleClaimItems        bool
	NeedsItemClaimConfirmation bool
	Payers                     []Payer
	Shares                     []Share
	Items                      []Item
	CreatedBy                  domainuser.User
	UpdatedBy                  domainuser.User
	CreatedAt                  time.Time
	UpdatedAt                  time.Time
	DeletedAt                  time.Time
}

func (e Expense) HasReceipt() bool {
	return strings.TrimSpace(e.ReceiptPath) != ""
}

func (e Expense) IsPayment() bool {
	return e.Kind == KindPayment
}

func (e Expense) IsConversion() bool {
	return e.Kind == KindConversion
}

func (e Expense) Deleted() bool {
	return !e.DeletedAt.IsZero()
}

// InvolvedPeople returns every person who paid, owes, or is assigned an item,
// deduplicated and sorted by id so activities and friendships get a deterministic order.
func (e Expense) InvolvedPeople() []domainuser.User {
	seen := make(map[uuid.UUID]struct{}, len(e.Payers)+len(e.Shares))
	people := make([]domainuser.User, 0, len(e.Payers)+len(e.Shares))
	add := func(person domainuser.User) {
		if person.ID == uuid.Nil {
			return
		}
		if _, ok := seen[person.ID]; ok {
			return
		}
		seen[person.ID] = struct{}{}
		people = append(people, person)
	}
	for _, payer := range e.Payers {
		add(payer.Person)
	}
	for _, share := range e.Shares {
		add(share.Person)
	}
	for _, item := range e.Items {
		for _, person := range item.People {
			add(person)
		}
	}
	slices.SortFunc(people, func(a, b domainuser.User) int {
		return strings.Compare(a.ID.String(), b.ID.String())
	})

	return people
}

// FirstNonMember returns the first of people who is not in members.
func FirstNonMember(members []uuid.UUID, people []domainuser.User) (domainuser.User, bool) {
	for _, person := range people {
		if !slices.Contains(members, person.ID) {
			return person, true
		}
	}

	return domainuser.User{}, false
}

// DepartedPerson returns an involved person who deleted their account, or,
// for a group expense, the first involved person who is not a current member.
func (e Expense) DepartedPerson(members []uuid.UUID) (domainuser.User, bool) {
	people := e.InvolvedPeople()
	for _, person := range people {
		if person.IsDeleted() {
			return person, true
		}
	}
	if e.GroupID != uuid.Nil {
		return FirstNonMember(members, people)
	}

	return domainuser.User{}, false
}

// InvolvedPersonIDs returns the ids of InvolvedPeople, in the same order.
func (e Expense) InvolvedPersonIDs() []uuid.UUID {
	people := e.InvolvedPeople()
	ids := make([]uuid.UUID, 0, len(people))
	for _, person := range people {
		ids = append(ids, person.ID)
	}

	return ids
}

// Participant is one person taking part in a split with their raw input value.
type Participant struct {
	PersonID uuid.UUID
	Value    string
}

type ItemInput struct {
	// ID names a line of the expense an update replaces; an empty ID asks for a
	// new one, and create and preview ignore it.
	ID          uuid.UUID
	Name        string
	AmountMinor int64
	PersonIDs   []uuid.UUID
}

// ItemClaim is one claim or unclaim of a line of an itemized expense.
type ItemClaim struct {
	GroupID     uuid.UUID
	ActorUserID uuid.UUID
	ExpenseID   uuid.UUID
	ItemID      uuid.UUID
	PersonID    uuid.UUID
	Claim       bool
	Everyone    bool
	UpdatedAt   time.Time
}

type SplitInput struct {
	Method       domainsplit.Method
	Participants []Participant
	Items        []ItemInput
	ExtrasMinor  int64
}

type Input struct {
	Kind                Kind
	GroupID             uuid.UUID
	Description         string
	Category            domaincategory.ID
	Currency            domainmoney.Currency
	TotalMinor          int64
	Date                time.Time
	Notes               string
	Payers              []Payer
	Split               SplitInput
	Repeat              Repeat
	LetPeopleClaimItems *bool
}

type PaymentInput struct {
	GroupID      uuid.UUID
	FromPersonID uuid.UUID
	ToPersonID   uuid.UUID
	Currency     domainmoney.Currency
	AmountMinor  int64
	Date         time.Time
	Notes        string
}

// Validated normalizes the input and checks the rules that do not need a
// database. An empty category is guessed from the description.
func (i Input) Validated() (Input, error) {
	description := strings.TrimSpace(i.Description)
	if description == "" || utf8.RuneCountInString(description) > MaxDescriptionLength {
		return Input{}, fmt.Errorf("%w must be between 1 and %d characters", ErrInvalidDescription, MaxDescriptionLength)
	}
	if i.TotalMinor <= 0 {
		return Input{}, fmt.Errorf("%w must be positive", ErrInvalidTotal)
	}
	if !i.Currency.Valid() {
		return Input{}, fmt.Errorf("%w must be three uppercase letters", ErrInvalidCurrency)
	}
	if i.Date.IsZero() {
		return Input{}, fmt.Errorf("%w is required", ErrInvalidDate)
	}
	if !i.Kind.Valid() {
		return Input{}, fmt.Errorf("%w: %q", ErrInvalidKind, i.Kind)
	}
	if i.Category == "" {
		i.Category = domaincategory.Guess(description)
	}
	if !domaincategory.IsValid(i.Category) {
		return Input{}, fmt.Errorf("%w: %q", ErrInvalidCategory, i.Category)
	}
	if i.Kind == KindExpense && i.Category == domaincategory.Payment {
		return Input{}, fmt.Errorf("%w: payment is only for recorded payments, not for an expense", ErrInvalidCategory)
	}
	if i.Repeat == "" {
		i.Repeat = RepeatNone
	}
	if !i.Repeat.Valid() {
		return Input{}, fmt.Errorf("%w: %q", ErrInvalidRepeat, i.Repeat)
	}
	if i.Kind == KindPayment && i.Repeat.Active() {
		return Input{}, ErrPaymentRepeat
	}
	if i.Repeat.Active() && hasUnclaimedItem(i.Split.Items) {
		return Input{}, ErrUnclaimedRepeat
	}
	if len(i.Payers) == 0 {
		return Input{}, fmt.Errorf("%w are required", ErrInvalidPayers)
	}
	for _, payer := range i.Payers {
		if payer.Person.ID == uuid.Nil {
			return Input{}, fmt.Errorf("%w: payer id is required", ErrInvalidPerson)
		}
	}
	if !i.Split.Method.Valid() {
		return Input{}, fmt.Errorf("%w: %q", ErrInvalidSplit, i.Split.Method)
	}
	if i.LetPeopleClaimItems != nil && *i.LetPeopleClaimItems && (!i.AllowsUnclaimed() || i.Split.Method != domainsplit.MethodItemized) {
		return Input{}, ErrClaimConfirmationUnavailable
	}
	for _, participant := range i.Split.Participants {
		if participant.PersonID == uuid.Nil {
			return Input{}, fmt.Errorf("%w: participant id is required", ErrInvalidPerson)
		}
	}
	for _, item := range i.Split.Items {
		if strings.TrimSpace(item.Name) == "" {
			return Input{}, fmt.Errorf("%w name is required", ErrInvalidItem)
		}
		for _, personID := range item.PersonIDs {
			if personID == uuid.Nil {
				return Input{}, fmt.Errorf("%w: item assignee id is required", ErrInvalidPerson)
			}
		}
	}
	i.Description = description
	i.Notes = strings.TrimSpace(i.Notes)
	i.Split.Items = normalizeItems(i.Split.Items)

	return i, nil
}

func normalizeItems(items []ItemInput) []ItemInput {
	out := make([]ItemInput, 0, len(items))
	for _, item := range items {
		out = append(out, ItemInput{
			ID:          item.ID,
			Name:        strings.TrimSpace(item.Name),
			AmountMinor: item.AmountMinor,
			PersonIDs:   append([]uuid.UUID(nil), item.PersonIDs...),
		})
	}

	return out
}

func hasUnclaimedItem(items []ItemInput) bool {
	for _, item := range items {
		if len(item.PersonIDs) == 0 {
			return true
		}
	}

	return false
}

// AllowsUnclaimed reports whether a line may be saved with nobody on it: only a
// group expense that does not repeat, so its payers carry the line until a
// member claims it.
func (i Input) AllowsUnclaimed() bool {
	return i.Kind == KindExpense && i.GroupID != uuid.Nil && !i.Repeat.Active()
}

func (i Input) ComputedShares() ([]Share, error) {
	splitInput := domainsplit.Input{
		Currency:       i.Currency,
		Total:          i.TotalMinor,
		Method:         i.Split.Method,
		AllowUnclaimed: i.AllowsUnclaimed(),
		ExtrasMinor:    i.Split.ExtrasMinor,
		Participants:   make([]domainsplit.Participant, 0, len(i.Split.Participants)),
		Items:          make([]domainsplit.Item, 0, len(i.Split.Items)),
		Payers:         make([]domainsplit.Payer, 0, len(i.Payers)),
	}
	values := make(map[uuid.UUID]string, len(i.Split.Participants))
	for _, participant := range i.Split.Participants {
		splitInput.Participants = append(splitInput.Participants, domainsplit.Participant{
			PersonID: domainsplit.PersonID(participant.PersonID.String()),
			Value:    strings.TrimSpace(participant.Value),
		})
		if value := strings.TrimSpace(participant.Value); value != "" {
			values[participant.PersonID] = value
		}
	}
	for _, item := range i.Split.Items {
		splitInput.Items = append(splitInput.Items, domainsplit.Item{
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
			PersonIDs:   personIDs(item.PersonIDs),
		})
	}
	for _, payer := range i.Payers {
		splitInput.Payers = append(splitInput.Payers, domainsplit.Payer{
			PersonID:  domainsplit.PersonID(payer.Person.ID.String()),
			PaidMinor: payer.PaidMinor,
		})
	}

	result, err := domainsplit.Compute(splitInput)
	if err != nil {
		return nil, fmt.Errorf("%w: %w", ErrInvalidSplit, err)
	}

	shares := make([]Share, 0, len(result.Shares))
	for _, share := range result.Shares {
		personID, parseErr := uuid.Parse(string(share.PersonID))
		if parseErr != nil {
			return nil, fmt.Errorf("%w: %s", ErrInvalidPerson, share.PersonID)
		}
		shares = append(shares, Share{
			Person:    domainuser.User{ID: personID},
			OwedMinor: share.OwedMinor,
			Value:     values[personID],
		})
	}

	return shares, nil
}

// ItemizedShares recomputes an itemized expense's shares from its payers and
// lines, which is how a claim change keeps every share equal to the lines.
func (e Expense) ItemizedShares() ([]Share, error) {
	return Input{
		Kind:        e.Kind,
		GroupID:     e.GroupID,
		Description: e.Description,
		Category:    e.Category,
		Currency:    e.Currency,
		TotalMinor:  e.TotalMinor,
		Date:        e.Date,
		Payers:      e.Payers,
		Repeat:      e.Repeat,
		Split: SplitInput{
			Method:      e.SplitMethod,
			Items:       itemInputs(e.Items),
			ExtrasMinor: e.ExtrasMinor,
		},
	}.ComputedShares()
}

func itemInputs(items []Item) []ItemInput {
	out := make([]ItemInput, 0, len(items))
	for _, item := range items {
		personIDs := make([]uuid.UUID, 0, len(item.People))
		for _, person := range item.People {
			personIDs = append(personIDs, person.ID)
		}
		out = append(out, ItemInput{
			ID:          item.ID,
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
			PersonIDs:   personIDs,
		})
	}

	return out
}

func (e Expense) Item(itemID uuid.UUID) (Item, bool) {
	for _, item := range e.Items {
		if item.ID == itemID {
			return item, true
		}
	}

	return Item{}, false
}

// ApplyItemClaim decides one claim change and reports whether it changes the
// expense. It answers on a locked expense, so it sees the current repeat state
// and the current people on the line.
func (e Expense) ApplyItemClaim(itemID uuid.UUID, personID uuid.UUID, claim bool) (bool, error) {
	if e.Deleted() {
		return false, ErrExpenseDeleted
	}
	item, ok := e.Item(itemID)
	if !ok {
		return false, ErrExpenseItemNotFound
	}
	if item.HasPerson(personID) == claim {
		return false, nil
	}
	if !claim && e.Repeat.Active() && len(item.People) == 1 {
		return false, ErrUnclaimedRepeat
	}

	return true, nil
}

// ItemClaimAnswer is what a claim change does to a person's answer about which
// lines of the expense are theirs.
type ItemClaimAnswer int

const (
	ItemClaimAnswerKept ItemClaimAnswer = iota
	ItemClaimAnswered
	ItemClaimAnswerCleared
)

// AnswerAfterClaim reports how an applied claim change affects the answer of
// claim.PersonID. It expects the expense as it was before the change.
func (e Expense) AnswerAfterClaim(claim ItemClaim) ItemClaimAnswer {
	hasOtherLine := slices.ContainsFunc(e.Items, func(item Item) bool {
		return item.ID != claim.ItemID && item.HasPerson(claim.PersonID)
	})
	if !claim.Claim && !hasOtherLine {
		return ItemClaimAnswerCleared
	}
	if claim.PersonID == claim.ActorUserID && !claim.Everyone {
		return ItemClaimAnswered
	}

	return ItemClaimAnswerKept
}

// AllowsItemClaims reports whether the expense has claimable lines: only an
// itemized group expense does.
func (e Expense) AllowsItemClaims() bool {
	return e.Kind == KindExpense && e.GroupID != uuid.Nil && e.SplitMethod == domainsplit.MethodItemized
}

func personIDs(ids []uuid.UUID) []domainsplit.PersonID {
	out := make([]domainsplit.PersonID, 0, len(ids))
	for _, id := range ids {
		out = append(out, domainsplit.PersonID(id.String()))
	}

	return out
}

// PaymentValidated converts a payment request into an expense input. A payment
// is one payer (the sender) and one share (the receiver) of the full amount,
// split exact, category payment.
func (p PaymentInput) PaymentValidated() (Input, error) {
	if p.FromPersonID == uuid.Nil || p.ToPersonID == uuid.Nil {
		return Input{}, fmt.Errorf("%w: from_person_id and to_person_id are required", ErrInvalidPerson)
	}
	if p.FromPersonID == p.ToPersonID {
		return Input{}, ErrSelfPayment
	}

	return Input{
		Kind:        KindPayment,
		GroupID:     p.GroupID,
		Description: PaymentDescription,
		Category:    domaincategory.Payment,
		Currency:    p.Currency,
		TotalMinor:  p.AmountMinor,
		Date:        p.Date,
		Notes:       p.Notes,
		Repeat:      RepeatNone,
		Payers: []Payer{{
			Person:    domainuser.User{ID: p.FromPersonID},
			PaidMinor: p.AmountMinor,
		}},
		Split: SplitInput{
			Method: domainsplit.MethodExact,
			Participants: []Participant{{
				PersonID: p.ToPersonID,
				Value:    strconv.FormatInt(p.AmountMinor, 10),
			}},
		},
	}, nil
}

// ChangedFields lists the editable fields whose value differs between two
// versions of an expense, in the order the activity payload documents them.
func ChangedFields(before Expense, after Expense) []string {
	changed := make([]string, 0, 9)
	if before.Description != after.Description {
		changed = append(changed, "description")
	}
	if before.TotalMinor != after.TotalMinor {
		changed = append(changed, "amount")
	}
	if before.Currency != after.Currency {
		changed = append(changed, "currency")
	}
	if !sameDate(before.Date, after.Date) {
		changed = append(changed, "date")
	}
	if before.Category != after.Category {
		changed = append(changed, "category")
	}
	if !samePayers(before.Payers, after.Payers) {
		changed = append(changed, "payers")
	}
	if !sameSplit(before, after) {
		changed = append(changed, "split")
	}
	if before.Notes != after.Notes {
		changed = append(changed, "notes")
	}
	if before.GroupID != after.GroupID {
		changed = append(changed, "group")
	}

	return changed
}

func sameDate(a time.Time, b time.Time) bool {
	return a.Format(time.DateOnly) == b.Format(time.DateOnly)
}

func samePayers(a []Payer, b []Payer) bool {
	if len(a) != len(b) {
		return false
	}
	left := make(map[uuid.UUID]int64, len(a))
	for _, payer := range a {
		left[payer.Person.ID] += payer.PaidMinor
	}
	for _, payer := range b {
		paid, ok := left[payer.Person.ID]
		if !ok || paid != payer.PaidMinor {
			return false
		}
		delete(left, payer.Person.ID)
	}

	return len(left) == 0
}

func sameSplit(a Expense, b Expense) bool {
	if a.SplitMethod != b.SplitMethod || a.ExtrasMinor != b.ExtrasMinor {
		return false
	}
	if len(a.Shares) != len(b.Shares) {
		return false
	}
	left := make(map[uuid.UUID]Share, len(a.Shares))
	for _, share := range a.Shares {
		left[share.Person.ID] = share
	}
	for _, share := range b.Shares {
		previous, ok := left[share.Person.ID]
		if !ok || previous.OwedMinor != share.OwedMinor || normalizeValue(previous.Value) != normalizeValue(share.Value) {
			return false
		}
		delete(left, share.Person.ID)
	}
	if len(left) != 0 {
		return false
	}
	if len(a.Items) != len(b.Items) {
		return false
	}
	for index := range a.Items {
		if !sameItem(a.Items[index], b.Items[index]) {
			return false
		}
	}

	return true
}

func normalizeValue(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return ""
	}
	if number, err := strconv.ParseFloat(trimmed, 64); err == nil {
		return strconv.FormatFloat(number, 'f', -1, 64)
	}

	return trimmed
}

func sameItem(a Item, b Item) bool {
	if a.Name != b.Name || a.AmountMinor != b.AmountMinor {
		return false
	}
	left := make(map[uuid.UUID]struct{}, len(a.People))
	for _, person := range a.People {
		left[person.ID] = struct{}{}
	}
	for _, person := range b.People {
		if _, ok := left[person.ID]; !ok {
			return false
		}
		delete(left, person.ID)
	}

	return len(left) == 0
}
