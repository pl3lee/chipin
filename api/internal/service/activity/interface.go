package activity

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
)

type ActivityRepository interface {
	ListFeed(ctx context.Context, query domainactivity.FeedQuery) (domainactivity.FeedPage, error)
	ListExpenseHistory(ctx context.Context, userID, expenseID uuid.UUID) ([]domainactivity.FeedItem, error)
	CanAccessExpense(ctx context.Context, userID, expenseID uuid.UUID) (bool, error)
	UnreadCount(ctx context.Context, userID uuid.UUID) (int64, error)
	MarkRead(ctx context.Context, userID uuid.UUID, activityIDs []uuid.UUID, readAt time.Time) error
}

type ListInput struct {
	UserID     uuid.UUID
	GroupID    uuid.UUID
	FromOthers bool
	Cursor     *domainactivity.Cursor
	Limit      int
}

type ListOutput struct {
	Page domainactivity.FeedPage
}

type UnreadCountInput struct {
	UserID uuid.UUID
}

type UnreadCountOutput struct {
	Count int64
}

type MarkReadInput struct {
	UserID      uuid.UUID
	ActivityIDs []uuid.UUID
}

type ExpenseHistoryInput struct {
	UserID    uuid.UUID
	ExpenseID uuid.UUID
}

type ExpenseHistoryOutput struct {
	Activities []domainactivity.FeedItem
}
