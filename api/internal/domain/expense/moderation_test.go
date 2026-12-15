package expense

import (
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
)

func TestModerateTextPreservesUnchangedFieldsAndSplit(t *testing.T) {
	itemID := uuid.New()
	otherID := uuid.New()
	previous := Expense{
		Description: "Legacy SHIT",
		Items:       []Item{{ID: itemID, Name: "Legacy SHIT", AmountMinor: 100}},
	}
	input := Expense{
		Description: previous.Description,
		Notes:       "Note: SHIT",
		Currency:    "EUR",
		TotalMinor:  200,
		Items: []Item{
			previous.Items[0],
			{ID: otherID, Name: "Café SHIT", AmountMinor: 100},
		},
	}
	want := input
	want.Notes = "Note: ****"
	want.Items = []Item{previous.Items[0], {ID: otherID, Name: "Café ****", AmountMinor: 100}}
	ctx, changes := moderation.Track(t.Context(), nil)
	input.ModerateText(ctx, &previous)
	if diff := cmp.Diff(want, input); diff != "" {
		t.Errorf("expense (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("expense_notes, item_name", changes.Fields()); diff != "" {
		t.Errorf("fields (-want +got):\n%s", diff)
	}
}
