package activity

import (
	"time"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

// Cursor is a keyset position in the newest-first activity feed. Activities are
// ordered by created_at then id, both descending.
type Cursor struct {
	CreatedAt time.Time
	ID        uuid.UUID
}

func (c Cursor) Valid() bool {
	return !c.CreatedAt.IsZero() && c.ID != uuid.Nil
}

// FeedQuery selects one person's activity feed. A non-nil GroupID additionally
// requires the person to be a current member of that group.
type FeedQuery struct {
	UserID     uuid.UUID
	GroupID    uuid.UUID
	FromOthers bool
	Limit      int
	Cursor     *Cursor
}

// SubjectExpense is the subject expense as it is now, visible to the caller
// only while they can still access that expense.
type SubjectExpense struct {
	Currency   string
	TotalMinor int64
	Kind       domainexpense.Kind
}

type FeedItem struct {
	ID             uuid.UUID
	Kind           Kind
	Actor          domainuser.User
	ViaAgent       bool
	GroupID        uuid.UUID
	GroupName      string
	ExpenseID      uuid.UUID
	Payload        Payload
	SubjectPerson  *domainuser.User
	SubjectExpense *SubjectExpense
	MyEffectMinor  int64
	CreatedAt      time.Time
	Read           bool
}

type FeedPage struct {
	Items      []FeedItem
	NextCursor *Cursor
}

func (p FeedPage) HasMore() bool {
	return p.NextCursor != nil
}
