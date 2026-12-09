package expense

import (
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
)

// DraftItem has a stable ID while people claim it. Shared preselects the draft's
// participants, and PersonIDs holds the current claims.
type DraftItem struct {
	ID     uuid.UUID
	Shared bool
	ItemInput
}

type ItemizedDraftInput struct {
	GroupID        uuid.UUID
	Description    string
	Category       domaincategory.ID
	Currency       domainmoney.Currency
	TotalMinor     int64
	Date           time.Time
	Notes          string
	Payers         []Payer
	ParticipantIDs []uuid.UUID
	Items          []DraftItem
	ExtrasMinor    int64
}

// ItemizedDraft tracks claims and confirmations before an expense is posted.
// The service must authorize mutations and serialize them with the ledger write.
type ItemizedDraft struct {
	ItemizedDraftInput
	Revision           int64
	ConfirmedPersonIDs []uuid.UUID
}

type ItemizedDraftRecord struct {
	ID              uuid.UUID
	CreatorID       uuid.UUID
	ViaAgent        bool
	PostedExpenseID uuid.UUID
	Cancelled       bool
	Draft           ItemizedDraft
}

func NewItemizedDraft(input ItemizedDraftInput) (ItemizedDraft, error) {
	if input.GroupID == uuid.Nil {
		return ItemizedDraft{}, ErrDraftGroupRequired
	}
	if len(input.ParticipantIDs) == 0 {
		return ItemizedDraft{}, fmt.Errorf("%w: at least one person is required", ErrDraftParticipants)
	}
	if len(input.Items) == 0 {
		return ItemizedDraft{}, fmt.Errorf("%w: at least one item is required", ErrInvalidItem)
	}

	participants := make(map[uuid.UUID]bool, len(input.ParticipantIDs))
	for _, id := range input.ParticipantIDs {
		if id == uuid.Nil || participants[id] {
			return ItemizedDraft{}, fmt.Errorf("%w: IDs must be present and unique", ErrDraftParticipants)
		}
		participants[id] = true
	}

	input.Payers = slices.Clone(input.Payers)
	input.ParticipantIDs = slices.Clone(input.ParticipantIDs)
	input.Items = slices.Clone(input.Items)
	draft := ItemizedDraft{ItemizedDraftInput: input, Revision: 1}

	// Validate receipt fields with the existing expense validator. Give unclaimed
	// lines a temporary assignee so open claims do not block draft creation.
	validation := draft.expenseInput()
	itemIDs := make(map[uuid.UUID]bool, len(input.Items))
	for index, item := range input.Items {
		if item.ID == uuid.Nil || itemIDs[item.ID] {
			return ItemizedDraft{}, fmt.Errorf("%w: item IDs must be present and unique", ErrInvalidItem)
		}
		itemIDs[item.ID] = true
		if len(item.PersonIDs) != 0 {
			return ItemizedDraft{}, fmt.Errorf("%w: individual claims must be added after draft creation", ErrInvalidItem)
		}
		if item.Shared {
			draft.Items[index].PersonIDs = slices.Clone(input.ParticipantIDs)
			validation.Split.Items[index].PersonIDs = draft.Items[index].PersonIDs
		} else {
			validation.Split.Items[index].PersonIDs = input.ParticipantIDs[:1]
		}
	}
	validated, err := validation.Validated()
	if err != nil {
		return ItemizedDraft{}, err
	}
	// Bound running totals before the split calculator adds minor units.
	payerRemaining := validated.TotalMinor
	for _, payer := range validated.Payers {
		if payer.PaidMinor <= 0 || payer.PaidMinor > payerRemaining {
			return ItemizedDraft{}, fmt.Errorf("%w: positive payments must add up to the total", ErrInvalidPayers)
		}
		payerRemaining -= payer.PaidMinor
	}
	itemRemaining := validated.TotalMinor
	for _, item := range validated.Split.Items {
		if item.AmountMinor <= 0 || item.AmountMinor > itemRemaining {
			return ItemizedDraft{}, fmt.Errorf("%w: positive items plus extras must add up to the total", ErrInvalidItem)
		}
		itemRemaining -= item.AmountMinor
	}
	if validated.Split.ExtrasMinor < 0 || validated.Split.ExtrasMinor != itemRemaining {
		return ItemizedDraft{}, fmt.Errorf("%w: items plus non-negative extras must add up to the total", ErrInvalidItem)
	}
	if _, err := validated.ComputedShares(); err != nil {
		return ItemizedDraft{}, err
	}
	draft.Description = validated.Description
	draft.Category = validated.Category
	draft.Notes = validated.Notes
	for index := range draft.Items {
		draft.Items[index].Name = validated.Split.Items[index].Name
	}
	return draft, nil
}

// RestoreSharedClaims expands legacy shared items. A stored empty list means
// that everyone opted out and must stay empty.
func (d *ItemizedDraft) RestoreSharedClaims() {
	for index := range d.Items {
		item := &d.Items[index]
		if item.Shared && item.PersonIDs == nil {
			item.PersonIDs = slices.Clone(d.ParticipantIDs)
		}
	}
}

func (d *ItemizedDraft) SetClaim(personID, itemID uuid.UUID, claimed bool) error {
	if !slices.Contains(d.ParticipantIDs, personID) {
		return ErrDraftNotParticipant
	}
	index := d.itemIndex(itemID)
	if index < 0 {
		return ErrDraftItemNotFound
	}
	item := &d.Items[index]
	claimIndex := slices.Index(item.PersonIDs, personID)
	if claimed == (claimIndex >= 0) {
		return nil
	}
	if claimed {
		item.PersonIDs = append(item.PersonIDs, personID)
	} else {
		item.PersonIDs = slices.Delete(item.PersonIDs, claimIndex, claimIndex+1)
	}
	if index := slices.Index(d.ConfirmedPersonIDs, personID); index >= 0 {
		d.ConfirmedPersonIDs = slices.Delete(d.ConfirmedPersonIDs, index, index+1)
	}
	d.Revision++
	return nil
}

func (d *ItemizedDraft) Confirm(personID uuid.UUID, revision int64) error {
	if !slices.Contains(d.ParticipantIDs, personID) {
		return ErrDraftNotParticipant
	}
	if revision != d.Revision {
		return ErrDraftRevision
	}
	if !slices.Contains(d.ConfirmedPersonIDs, personID) {
		d.ConfirmedPersonIDs = append(d.ConfirmedPersonIDs, personID)
	}
	return nil
}

// ReassignPerson moves a claimed placeholder's item assignments to the member.
// The group reviews the new allocation before the draft can post.
func (d *ItemizedDraft) ReassignPerson(from, to uuid.UUID) {
	replace := func(ids []uuid.UUID) []uuid.UUID {
		index := slices.Index(ids, from)
		if index < 0 {
			return ids
		}
		if slices.Contains(ids, to) {
			return slices.Delete(ids, index, index+1)
		}
		ids[index] = to
		return ids
	}
	d.ParticipantIDs = replace(d.ParticipantIDs)
	for index := range d.Items {
		d.Items[index].PersonIDs = replace(d.Items[index].PersonIDs)
	}
	fromIndex := slices.IndexFunc(d.Payers, func(payer Payer) bool { return payer.Person.ID == from })
	if fromIndex >= 0 {
		toIndex := slices.IndexFunc(d.Payers, func(payer Payer) bool { return payer.Person.ID == to })
		if toIndex < 0 {
			d.Payers[fromIndex].Person.ID = to
		} else {
			d.Payers[toIndex].PaidMinor += d.Payers[fromIndex].PaidMinor
			d.Payers = slices.Delete(d.Payers, fromIndex, fromIndex+1)
		}
	}
	d.ConfirmedPersonIDs = nil
	d.Revision++
}

func (d ItemizedDraft) AllocatedItemCount() int {
	var allocated int
	for _, item := range d.Items {
		if len(item.PersonIDs) > 0 {
			allocated++
		}
	}
	return allocated
}

func (d ItemizedDraft) PreviewShares() ([]Share, error) {
	if d.AllocatedItemCount() != len(d.Items) {
		return nil, ErrDraftUnallocated
	}
	return d.expenseInput().ComputedShares()
}

func (d ItemizedDraft) PostingInput() (Input, error) {
	if d.AllocatedItemCount() != len(d.Items) {
		return Input{}, ErrDraftUnallocated
	}
	for _, personID := range d.ParticipantIDs {
		if !slices.Contains(d.ConfirmedPersonIDs, personID) {
			return Input{}, ErrDraftUnconfirmed
		}
	}
	return d.expenseInput(), nil
}

func (d ItemizedDraft) itemIndex(id uuid.UUID) int {
	return slices.IndexFunc(d.Items, func(item DraftItem) bool { return item.ID == id })
}

func (d ItemizedDraft) expenseInput() Input {
	items := make([]ItemInput, 0, len(d.Items))
	for _, item := range d.Items {
		items = append(items, ItemInput{
			Name:        item.Name,
			AmountMinor: item.AmountMinor,
			PersonIDs:   slices.Clone(item.PersonIDs),
		})
	}
	return Input{
		Kind:        KindExpense,
		GroupID:     d.GroupID,
		Description: d.Description,
		Category:    d.Category,
		Currency:    d.Currency,
		TotalMinor:  d.TotalMinor,
		Date:        d.Date,
		Notes:       d.Notes,
		Payers:      slices.Clone(d.Payers),
		Repeat:      RepeatNone,
		Split: SplitInput{
			Method:      domainsplit.MethodItemized,
			Items:       items,
			ExtrasMinor: d.ExtrasMinor,
		},
	}
}
