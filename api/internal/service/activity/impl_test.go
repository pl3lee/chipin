package activity

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	ctx       = context.Background()
	now       = time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC)
	meID      = uuid.MustParse("0195df03-b401-7000-8000-00000000d001")
	groupID   = uuid.MustParse("0195df03-b401-7000-8000-00000000d002")
	expenseID = uuid.MustParse("0195df03-b401-7000-8000-00000000d003")
)

func newTestService(t *testing.T) (*ActivityServiceImpl, *ActivityRepositoryMock) {
	t.Helper()

	repository := NewActivityRepositoryMock(t)
	service := NewActivityService(repository)
	service.now = func() time.Time { return now }

	return service, repository
}

func TestActivityServiceListLimits(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		limit     int
		wantLimit int
	}{
		{name: "default", limit: 0, wantLimit: 50},
		{name: "explicit", limit: 25, wantLimit: 25},
		{name: "clamped", limit: 500, wantLimit: 100},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service, repository := newTestService(t)
			repository.EXPECT().ListFeed(mock.Anything, domainactivity.FeedQuery{
				UserID: meID, GroupID: groupID, Limit: tt.wantLimit,
			}).Return(domainactivity.FeedPage{Items: []domainactivity.FeedItem{}}, nil)

			result, err := service.List(ctx, ListInput{UserID: meID, GroupID: groupID, Limit: tt.limit})
			require.NoError(t, err)
			require.Empty(t, result.Page.Items)
		})
	}
}

func TestActivityServiceListFromOthers(t *testing.T) {
	t.Parallel()

	service, repository := newTestService(t)
	repository.EXPECT().ListFeed(mock.Anything, domainactivity.FeedQuery{
		UserID: meID, GroupID: groupID, Limit: 50, FromOthers: true,
	}).Return(domainactivity.FeedPage{Items: []domainactivity.FeedItem{}}, nil)

	result, err := service.List(ctx, ListInput{UserID: meID, GroupID: groupID, FromOthers: true})
	require.NoError(t, err)
	require.Empty(t, result.Page.Items)
}

func TestActivityServiceUnreadCount(t *testing.T) {
	t.Parallel()

	service, repository := newTestService(t)
	repository.EXPECT().UnreadCount(mock.Anything, meID).Return(int64(7), nil)

	result, err := service.UnreadCount(ctx, UnreadCountInput{UserID: meID})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(UnreadCountOutput{Count: 7}, result))
}

func TestActivityServiceMarkRead(t *testing.T) {
	t.Parallel()

	first := uuid.MustParse("0195df03-b401-7000-8000-00000000d010")

	t.Run("named activities", func(t *testing.T) {
		t.Parallel()

		service, repository := newTestService(t)
		repository.EXPECT().MarkRead(mock.Anything, meID, []uuid.UUID{first}, now).Return(nil)

		require.NoError(t, service.MarkRead(ctx, MarkReadInput{UserID: meID, ActivityIDs: []uuid.UUID{first}}))
	})

	t.Run("all unread", func(t *testing.T) {
		t.Parallel()

		service, repository := newTestService(t)
		repository.EXPECT().MarkRead(mock.Anything, meID, mock.MatchedBy(func(ids []uuid.UUID) bool {
			return len(ids) == 0
		}), now).Return(nil)

		require.NoError(t, service.MarkRead(ctx, MarkReadInput{UserID: meID}))
	})

	t.Run("too many ids", func(t *testing.T) {
		t.Parallel()

		service, _ := newTestService(t)
		ids := make([]uuid.UUID, maxReadIDs+1)

		require.ErrorIs(t, service.MarkRead(ctx, MarkReadInput{UserID: meID, ActivityIDs: ids}), domainactivity.ErrTooManyReadActivity)
	})
}

func TestActivityServiceExpenseHistory(t *testing.T) {
	t.Parallel()

	item := domainactivity.FeedItem{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000d020"), Kind: domainactivity.KindExpenseCreated}

	t.Run("invisible expense looks missing", func(t *testing.T) {
		t.Parallel()

		service, repository := newTestService(t)
		repository.EXPECT().CanAccessExpense(mock.Anything, meID, expenseID).Return(false, nil)

		_, err := service.ExpenseHistory(ctx, ExpenseHistoryInput{UserID: meID, ExpenseID: expenseID})
		require.ErrorIs(t, err, domainactivity.ErrExpenseNotFound)
	})

	t.Run("visible expense returns its timeline", func(t *testing.T) {
		t.Parallel()

		service, repository := newTestService(t)
		repository.EXPECT().CanAccessExpense(mock.Anything, meID, expenseID).Return(true, nil)
		repository.EXPECT().ListExpenseHistory(mock.Anything, meID, expenseID).Return([]domainactivity.FeedItem{item}, nil)

		result, err := service.ExpenseHistory(ctx, ExpenseHistoryInput{UserID: meID, ExpenseID: expenseID})
		require.NoError(t, err)
		require.Empty(t, cmp.Diff([]domainactivity.FeedItem{item}, result.Activities))
	})
}
