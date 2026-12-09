package expense_test

import (
	"errors"
	"math"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/user"
)

var (
	draftAlex = uuid.MustParse("019d37b7-0000-7000-8000-000000000001")
	draftSam  = uuid.MustParse("019d37b7-0000-7000-8000-000000000002")
	draftLee  = uuid.MustParse("019d37b7-0000-7000-8000-000000000003")
)

func draftInput() expense.ItemizedDraftInput {
	return expense.ItemizedDraftInput{
		GroupID:        uuid.New(),
		Description:    " Dinner ",
		Currency:       "CAD",
		TotalMinor:     1100,
		Date:           time.Date(2026, 12, 8, 0, 0, 0, 0, time.UTC),
		Payers:         []expense.Payer{{Person: user.User{ID: draftAlex}, PaidMinor: 1100}},
		ParticipantIDs: []uuid.UUID{draftAlex, draftSam, draftLee},
		Items: []expense.DraftItem{
			{ID: uuid.New(), ItemInput: expense.ItemInput{Name: " Pasta ", AmountMinor: 601}},
			{ID: uuid.New(), Shared: true, ItemInput: expense.ItemInput{Name: "Salad", AmountMinor: 399}},
		},
		ExtrasMinor: 100,
	}
}

func TestItemizedDraftPosting(t *testing.T) {
	input := draftInput()
	draft, err := expense.NewItemizedDraft(input)
	if err != nil {
		t.Fatal(err)
	}
	if got := draft.AllocatedItemCount(); got != 1 {
		t.Fatalf("allocated items = %d, want 1", got)
	}
	if _, err := draft.PreviewShares(); !errors.Is(err, expense.ErrDraftUnallocated) {
		t.Fatalf("preview error = %v, want unallocated", err)
	}
	if err := draft.Confirm(draftAlex, draft.Revision); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]uuid.UUID{draftAlex}, draft.ConfirmedPersonIDs); diff != "" {
		t.Fatalf("early confirmations (-want +got):\n%s", diff)
	}
	if _, err := draft.PostingInput(); !errors.Is(err, expense.ErrDraftUnallocated) {
		t.Fatalf("posting error = %v, want unallocated", err)
	}

	for _, personID := range []uuid.UUID{draftAlex, draftSam} {
		if err := draft.SetClaim(personID, input.Items[0].ID, true); err != nil {
			t.Fatal(err)
		}
	}
	wantShares := []expense.Share{
		{Person: user.User{ID: draftAlex}, OwedMinor: 478},
		{Person: user.User{ID: draftSam}, OwedMinor: 476},
		{Person: user.User{ID: draftLee}, OwedMinor: 146},
	}
	shares, err := draft.PreviewShares()
	if err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff(wantShares, shares); diff != "" {
		t.Fatalf("preview shares (-want +got):\n%s", diff)
	}

	for _, personID := range []uuid.UUID{draftAlex, draftSam} {
		if err := draft.Confirm(personID, draft.Revision); err != nil {
			t.Fatal(err)
		}
	}
	if _, err := draft.PostingInput(); !errors.Is(err, expense.ErrDraftUnconfirmed) {
		t.Fatalf("posting error = %v, want unconfirmed", err)
	}
	if err := draft.Confirm(draftLee, draft.Revision); err != nil {
		t.Fatal(err)
	}
	posting, err := draft.PostingInput()
	if err != nil {
		t.Fatal(err)
	}
	wantItems := []expense.ItemInput{
		{Name: "Pasta", AmountMinor: 601, PersonIDs: []uuid.UUID{draftAlex, draftSam}},
		{Name: "Salad", AmountMinor: 399, PersonIDs: input.ParticipantIDs},
	}
	if diff := cmp.Diff(wantItems, posting.Split.Items); diff != "" {
		t.Fatalf("posting items (-want +got):\n%s", diff)
	}
}

func TestItemizedDraftClaimChanges(t *testing.T) {
	input := draftInput()
	draft, err := expense.NewItemizedDraft(input)
	if err != nil {
		t.Fatal(err)
	}
	itemID := input.Items[0].ID
	if err := draft.SetClaim(uuid.New(), itemID, true); !errors.Is(err, expense.ErrDraftNotParticipant) {
		t.Fatalf("nonparticipant claim error = %v, want not participant", err)
	}
	if err := draft.SetClaim(draftAlex, itemID, true); err != nil {
		t.Fatal(err)
	}
	revision := draft.Revision
	for _, personID := range []uuid.UUID{draftAlex, draftSam} {
		if err := draft.Confirm(personID, revision); err != nil {
			t.Fatal(err)
		}
	}
	if err := draft.SetClaim(draftAlex, itemID, true); err != nil {
		t.Fatal(err)
	}
	if draft.Revision != revision {
		t.Fatal("retrying a claim changed the revision")
	}
	if err := draft.SetClaim(draftAlex, itemID, false); err != nil {
		t.Fatal(err)
	}
	if diff := cmp.Diff([]uuid.UUID{draftSam}, draft.ConfirmedPersonIDs); diff != "" {
		t.Fatalf("confirmations after unclaim (-want +got):\n%s", diff)
	}
	if err := draft.Confirm(draftAlex, revision); !errors.Is(err, expense.ErrDraftRevision) {
		t.Fatalf("stale confirmation error = %v, want revision conflict", err)
	}
	if err := draft.Confirm(draftAlex, draft.Revision); err != nil {
		t.Fatalf("confirm after removing the last claim: %v", err)
	}
}

func TestItemizedDraftParticipantCanConfirmWithoutClaiming(t *testing.T) {
	input := draftInput()
	input.Items[1].Shared = false
	draft, err := expense.NewItemizedDraft(input)
	if err != nil {
		t.Fatal(err)
	}
	for _, item := range input.Items {
		if err := draft.SetClaim(draftAlex, item.ID, true); err != nil {
			t.Fatal(err)
		}
	}
	for _, personID := range input.ParticipantIDs {
		if err := draft.Confirm(personID, draft.Revision); err != nil {
			t.Fatal(err)
		}
	}
	posting, err := draft.PostingInput()
	if err != nil {
		t.Fatal(err)
	}
	shares, err := posting.ComputedShares()
	if err != nil {
		t.Fatal(err)
	}
	want := []expense.Share{{Person: user.User{ID: draftAlex}, OwedMinor: input.TotalMinor}}
	if diff := cmp.Diff(want, shares); diff != "" {
		t.Fatalf("posting shares (-want +got):\n%s", diff)
	}
}

func TestNewItemizedDraftValidation(t *testing.T) {
	tests := []struct {
		name  string
		edit  func(*expense.ItemizedDraftInput)
		error error
	}{
		{"direct expense", func(input *expense.ItemizedDraftInput) { input.GroupID = uuid.Nil }, expense.ErrDraftGroupRequired},
		{"duplicate participant", func(input *expense.ItemizedDraftInput) {
			input.ParticipantIDs = append(input.ParticipantIDs, draftAlex)
		}, expense.ErrDraftParticipants},
		{"duplicate line ID", func(input *expense.ItemizedDraftInput) { input.Items[1].ID = input.Items[0].ID }, expense.ErrInvalidItem},
		{"unreconciled receipt", func(input *expense.ItemizedDraftInput) { input.ExtrasMinor++ }, expense.ErrInvalidItem},
		{"overflowing line", func(input *expense.ItemizedDraftInput) { input.Items[1].AmountMinor = math.MaxInt64 }, expense.ErrInvalidItem},
		{"payer total mismatch", func(input *expense.ItemizedDraftInput) { input.Payers[0].PaidMinor-- }, expense.ErrInvalidSplit},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			input := draftInput()
			test.edit(&input)
			if _, err := expense.NewItemizedDraft(input); !errors.Is(err, test.error) {
				t.Fatalf("error = %v, want %v", err, test.error)
			}
		})
	}
}
