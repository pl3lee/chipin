package activity

import (
	"context"
	"fmt"
	"time"

	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
)

const (
	defaultLimit = 50
	maxLimit     = 100
	maxReadIDs   = 200
)

type ActivityServiceImpl struct {
	activityRepository ActivityRepository
	now                func() time.Time
}

func NewActivityService(activityRepository ActivityRepository) *ActivityServiceImpl {
	return &ActivityServiceImpl{
		activityRepository: activityRepository,
		now:                func() time.Time { return time.Now().UTC() },
	}
}

func (s *ActivityServiceImpl) List(ctx context.Context, input ListInput) (ListOutput, error) {
	limit := input.Limit
	if limit <= 0 {
		limit = defaultLimit
	}
	if limit > maxLimit {
		limit = maxLimit
	}

	page, err := s.activityRepository.ListFeed(ctx, domainactivity.FeedQuery{
		UserID:     input.UserID,
		GroupID:    input.GroupID,
		FromOthers: input.FromOthers,
		Limit:      limit,
		Cursor:     input.Cursor,
	})
	if err != nil {
		return ListOutput{}, fmt.Errorf("list activity: %w", err)
	}

	return ListOutput{Page: page}, nil
}

func (s *ActivityServiceImpl) UnreadCount(ctx context.Context, input UnreadCountInput) (UnreadCountOutput, error) {
	count, err := s.activityRepository.UnreadCount(ctx, input.UserID)
	if err != nil {
		return UnreadCountOutput{}, fmt.Errorf("count unread activity: %w", err)
	}

	return UnreadCountOutput{Count: count}, nil
}

// MarkRead marks the named activities read, or every unread activity when the
// list is empty.
func (s *ActivityServiceImpl) MarkRead(ctx context.Context, input MarkReadInput) error {
	if len(input.ActivityIDs) > maxReadIDs {
		return fmt.Errorf("%w: at most %d activities at a time", domainactivity.ErrTooManyReadActivity, maxReadIDs)
	}

	if err := s.activityRepository.MarkRead(ctx, input.UserID, input.ActivityIDs, s.now()); err != nil {
		return fmt.Errorf("mark activity read: %w", err)
	}

	return nil
}

// ExpenseHistory returns the timeline of one expense after checking that the
// caller can see the expense.
func (s *ActivityServiceImpl) ExpenseHistory(ctx context.Context, input ExpenseHistoryInput) (ExpenseHistoryOutput, error) {
	canAccess, err := s.activityRepository.CanAccessExpense(ctx, input.UserID, input.ExpenseID)
	if err != nil {
		return ExpenseHistoryOutput{}, fmt.Errorf("check expense access: %w", err)
	}
	if !canAccess {
		return ExpenseHistoryOutput{}, fmt.Errorf("expense history: %w", domainactivity.ErrExpenseNotFound)
	}

	activities, err := s.activityRepository.ListExpenseHistory(ctx, input.UserID, input.ExpenseID)
	if err != nil {
		return ExpenseHistoryOutput{}, fmt.Errorf("expense history: %w", err)
	}

	return ExpenseHistoryOutput{Activities: activities}, nil
}
