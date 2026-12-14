package activity

import (
	"time"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
)

type Kind string

const (
	KindExpenseCreated     Kind = "expense_created"
	KindExpenseUpdated     Kind = "expense_updated"
	KindExpenseDeleted     Kind = "expense_deleted"
	KindExpenseRestored    Kind = "expense_restored"
	KindCommentAdded       Kind = "comment_added"
	KindItemClaimed        Kind = "item_claimed"
	KindItemUnclaimed      Kind = "item_unclaimed"
	KindPaymentRecorded    Kind = "payment_recorded"
	KindPaymentUpdated     Kind = "payment_updated"
	KindGroupCreated       Kind = "group_created"
	KindGroupUpdated       Kind = "group_updated"
	KindMemberAdded        Kind = "member_added"
	KindMemberRemoved      Kind = "member_removed"
	KindMemberJoined       Kind = "member_joined"
	KindPlaceholderClaimed Kind = "placeholder_claimed"
	KindReminderSent       Kind = "reminder_sent"
	KindCurrencyConverted  Kind = "currency_converted"
	KindConversionDeleted  Kind = "conversion_deleted"
	KindConversionRestored Kind = "conversion_restored"
)

// SubjectExpense is the subject expense as it is now, visible to the caller
// only while they can still access that expense.
type SubjectExpense struct {
	Currency   string
	TotalMinor int64
	Kind       domainexpense.Kind
}

// Payload is the typed event body stored in activities.payload as JSONB. Every
// field is optional: each kind fills in the ones its readers need.
type Payload struct {
	ExpenseDescription string     `json:"expense_description,omitempty"`
	TotalMinor         *int64     `json:"total_minor,omitempty"`
	Currency           string     `json:"currency,omitempty"`
	ChangedFields      []string   `json:"changed_fields,omitempty"`
	CommentBody        string     `json:"comment_body,omitempty"`
	CommentID          *uuid.UUID `json:"comment_id,omitempty"`
	ItemName           string     `json:"item_name,omitempty"`
	SubjectPersonID    *uuid.UUID `json:"subject_person_id,omitempty"`
	GroupName          string     `json:"group_name,omitempty"`
}

type Activity struct {
	ID          uuid.UUID
	ActorUserID uuid.UUID
	ViaAgent    bool
	Kind        Kind
	GroupID     uuid.UUID
	ExpenseID   uuid.UUID
	Payload     Payload
	CreatedAt   time.Time
}

// NewActivity is what a feature repository records after a write. Recipients
// are the people who see the activity in their feed; the actor is added as a
// recipient with read_at set by the recorder.
type NewActivity struct {
	ID          uuid.UUID
	ActorUserID uuid.UUID
	ViaAgent    bool
	Kind        Kind
	GroupID     uuid.UUID
	ExpenseID   uuid.UUID
	Payload     Payload
	Recipients  []uuid.UUID
	CreatedAt   time.Time
}

// RecipientsWithActor returns the recipients with the actor included once, so
// the actor always sees their own action in the feed (already read).
func (a NewActivity) RecipientsWithActor() []uuid.UUID {
	recipients := make([]uuid.UUID, 0, len(a.Recipients)+1)
	seen := make(map[uuid.UUID]struct{}, len(a.Recipients)+1)

	for _, recipientID := range append([]uuid.UUID{a.ActorUserID}, a.Recipients...) {
		if recipientID == uuid.Nil {
			continue
		}
		if _, exists := seen[recipientID]; exists {
			continue
		}
		seen[recipientID] = struct{}{}
		recipients = append(recipients, recipientID)
	}

	return recipients
}

func (k Kind) Valid() bool {
	switch k {
	case KindExpenseCreated,
		KindExpenseUpdated,
		KindExpenseDeleted,
		KindExpenseRestored,
		KindCommentAdded,
		KindItemClaimed,
		KindItemUnclaimed,
		KindPaymentRecorded,
		KindPaymentUpdated,
		KindGroupCreated,
		KindGroupUpdated,
		KindMemberAdded,
		KindMemberRemoved,
		KindMemberJoined,
		KindPlaceholderClaimed,
		KindReminderSent,
		KindCurrencyConverted,
		KindConversionDeleted,
		KindConversionRestored:
		return true
	default:
		return false
	}
}
