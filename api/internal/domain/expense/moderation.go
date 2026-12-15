package expense

import (
	"context"

	"github.com/pl3lee/chipin/api/internal/domain/moderation"
)

// ModerateText masks new or edited fields before storage and activity creation.
// The validated split, category and other structured fields stay as prepared.
func (e *Expense) ModerateText(ctx context.Context, previous *Expense) {
	if previous == nil || e.Description != previous.Description {
		e.Description = moderation.Mask(ctx, moderation.ExpenseDescription, e.Description)
	}
	if previous == nil || e.Notes != previous.Notes {
		field := moderation.ExpenseNotes
		if e.IsPayment() {
			field = moderation.PaymentNotes
		}
		e.Notes = moderation.Mask(ctx, field, e.Notes)
	}
	for index := range e.Items {
		item := &e.Items[index]
		if previous != nil {
			if oldItem, found := previous.Item(item.ID); found && oldItem.Name == item.Name {
				continue
			}
		}
		item.Name = moderation.Mask(ctx, moderation.ItemName, item.Name)
	}
}
