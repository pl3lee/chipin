package activity

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

// ListFeed returns one person's activity feed newest first, using keyset
// pagination on (created_at, id).
func (r *ActivityRepositoryImpl) ListFeed(ctx context.Context, query domainactivity.FeedQuery) (domainactivity.FeedPage, error) {
	params := sqlc.ListActivityFeedParams{
		UserID:     pgtypeUUID(query.UserID),
		GroupID:    pgtypeUUID(query.GroupID),
		FromOthers: query.FromOthers,
		LimitCount: int32(query.Limit + 1),
	}
	if query.Cursor != nil {
		params.CursorCreatedAt = pgtypeTimestamptz(query.Cursor.CreatedAt)
		params.CursorID = pgtypeUUID(query.Cursor.ID)
	}

	rows, err := r.queries.ListActivityFeed(ctx, params)
	if err != nil {
		return domainactivity.FeedPage{}, fmt.Errorf("list activity feed: %w", err)
	}

	var nextCursor *domainactivity.Cursor
	if len(rows) > query.Limit {
		rows = rows[:query.Limit]
		if len(rows) > 0 {
			last := rows[len(rows)-1]
			nextCursor = &domainactivity.Cursor{
				CreatedAt: timeFromPgtype(last.CreatedAt),
				ID:        uuidFromPgtype(last.ID),
			}
		}
	}

	items := make([]domainactivity.FeedItem, 0, len(rows))
	for _, row := range rows {
		item, itemErr := toFeedItem(row)
		if itemErr != nil {
			return domainactivity.FeedPage{}, itemErr
		}
		items = append(items, item)
	}

	return domainactivity.FeedPage{Items: items, NextCursor: nextCursor}, nil
}

func (r *ActivityRepositoryImpl) ListExpenseHistory(ctx context.Context, userID, expenseID uuid.UUID) ([]domainactivity.FeedItem, error) {
	rows, err := r.queries.ListExpenseHistory(ctx, sqlc.ListExpenseHistoryParams{
		UserID:    pgtypeUUID(userID),
		ExpenseID: pgtypeUUID(expenseID),
	})
	if err != nil {
		return nil, fmt.Errorf("list expense history: %w", err)
	}

	items := make([]domainactivity.FeedItem, 0, len(rows))
	for _, row := range rows {
		item, itemErr := toHistoryItem(row)
		if itemErr != nil {
			return nil, itemErr
		}
		items = append(items, item)
	}

	return items, nil
}

// CanAccessExpense reports whether the person may see the expense: a current
// group member, or a payer or participant of a direct expense.
func (r *ActivityRepositoryImpl) CanAccessExpense(ctx context.Context, userID, expenseID uuid.UUID) (bool, error) {
	canAccess, err := r.queries.CanAccessExpense(ctx, sqlc.CanAccessExpenseParams{
		UserID:    pgtypeUUID(userID),
		ExpenseID: pgtypeUUID(expenseID),
	})
	if err != nil {
		return false, fmt.Errorf("can access expense: %w", err)
	}

	return canAccess, nil
}

func (r *ActivityRepositoryImpl) UnreadCount(ctx context.Context, userID uuid.UUID) (int64, error) {
	count, err := r.queries.CountUnreadActivities(ctx, pgtypeUUID(userID))
	if err != nil {
		return 0, fmt.Errorf("count unread activities: %w", err)
	}

	return count, nil
}

// MarkRead marks the given activities read for the person, or every unread
// activity when the list is empty.
func (r *ActivityRepositoryImpl) MarkRead(ctx context.Context, userID uuid.UUID, activityIDs []uuid.UUID, readAt time.Time) error {
	if len(activityIDs) == 0 {
		if err := r.queries.MarkAllActivitiesRead(ctx, sqlc.MarkAllActivitiesReadParams{
			UserID: pgtypeUUID(userID),
			ReadAt: pgtypeTimestamptz(readAt),
		}); err != nil {
			return fmt.Errorf("mark all activities read: %w", err)
		}

		return nil
	}

	for _, activityID := range activityIDs {
		if err := r.queries.MarkActivityRead(ctx, sqlc.MarkActivityReadParams{
			UserID:     pgtypeUUID(userID),
			ActivityID: pgtypeUUID(activityID),
			ReadAt:     pgtypeTimestamptz(readAt),
		}); err != nil {
			return fmt.Errorf("mark activity read: %w", err)
		}
	}

	return nil
}

type activityRow struct {
	id                pgtype.UUID
	viaAgent          bool
	kind              string
	groupID           pgtype.UUID
	expenseID         pgtype.UUID
	payload           []byte
	createdAt         pgtype.Timestamptz
	readAt            pgtype.Timestamptz
	groupName         string
	myPaidMinor       int64
	myOwedMinor       int64
	subjectCurrency   string
	subjectTotalMinor int64
	subjectKind       string
	actorPerson       domainuser.User
	subjectPerson     domainuser.User
}

func toFeedItem(row sqlc.ListActivityFeedRow) (domainactivity.FeedItem, error) {
	return toDomainFeedItem(activityRow{
		id:                row.ID,
		viaAgent:          row.ViaAgent,
		kind:              row.Kind,
		groupID:           row.GroupID,
		expenseID:         row.ExpenseID,
		payload:           row.Payload,
		createdAt:         row.CreatedAt,
		readAt:            row.ReadAt,
		groupName:         row.GroupName,
		myPaidMinor:       row.MyPaidMinor,
		myOwedMinor:       row.MyOwedMinor,
		subjectCurrency:   row.SubjectCurrency,
		subjectTotalMinor: row.SubjectTotalMinor,
		subjectKind:       row.SubjectKind,
		actorPerson:       personFromActivityColumns(row.ActorRowID, row.ActorHasIdentity, row.ActorEmail, row.ActorName, row.ActorAvatarUrl, row.ActorDefaultCurrency, row.ActorCreatedByUserID, row.ActorCreatedAt, row.ActorUpdatedAt, row.ActorDeletedAt),
		subjectPerson:     personFromActivityColumns(row.SubjectRowID, row.SubjectHasIdentity, row.SubjectEmail, row.SubjectName, row.SubjectAvatarUrl, row.SubjectDefaultCurrency, row.SubjectCreatedByUserID, row.SubjectCreatedAt, row.SubjectUpdatedAt, row.SubjectDeletedAt),
	})
}

func toHistoryItem(row sqlc.ListExpenseHistoryRow) (domainactivity.FeedItem, error) {
	return toDomainFeedItem(activityRow{
		id:                row.ID,
		viaAgent:          row.ViaAgent,
		kind:              row.Kind,
		groupID:           row.GroupID,
		expenseID:         row.ExpenseID,
		payload:           row.Payload,
		createdAt:         row.CreatedAt,
		readAt:            row.ReadAt,
		groupName:         row.GroupName,
		myPaidMinor:       row.MyPaidMinor,
		myOwedMinor:       row.MyOwedMinor,
		subjectCurrency:   row.SubjectCurrency,
		subjectTotalMinor: row.SubjectTotalMinor,
		subjectKind:       row.SubjectKind,
		actorPerson:       personFromActivityColumns(row.ActorRowID, row.ActorHasIdentity, row.ActorEmail, row.ActorName, row.ActorAvatarUrl, row.ActorDefaultCurrency, row.ActorCreatedByUserID, row.ActorCreatedAt, row.ActorUpdatedAt, row.ActorDeletedAt),
		subjectPerson:     personFromActivityColumns(row.SubjectRowID, row.SubjectHasIdentity, row.SubjectEmail, row.SubjectName, row.SubjectAvatarUrl, row.SubjectDefaultCurrency, row.SubjectCreatedByUserID, row.SubjectCreatedAt, row.SubjectUpdatedAt, row.SubjectDeletedAt),
	})
}

func toDomainFeedItem(row activityRow) (domainactivity.FeedItem, error) {
	payload, err := unmarshalPayload(row.payload)
	if err != nil {
		return domainactivity.FeedItem{}, err
	}

	var subject *domainuser.User
	if row.subjectPerson.ID != uuid.Nil {
		subjectValue := row.subjectPerson
		subject = &subjectValue
	}

	var subjectExpense *domainactivity.SubjectExpense
	if row.subjectCurrency != "" {
		subjectExpense = &domainactivity.SubjectExpense{
			Currency:   row.subjectCurrency,
			TotalMinor: row.subjectTotalMinor,
			Kind:       domainexpense.Kind(row.subjectKind),
		}
	}
	myEffect := row.myPaidMinor - row.myOwedMinor
	if subjectExpense == nil && uuidFromPgtype(row.expenseID) != uuid.Nil {
		myEffect = 0
	}

	return domainactivity.FeedItem{
		ID:             uuidFromPgtype(row.id),
		Kind:           domainactivity.Kind(row.kind),
		Actor:          row.actorPerson,
		ViaAgent:       row.viaAgent,
		GroupID:        uuidFromPgtype(row.groupID),
		GroupName:      row.groupName,
		ExpenseID:      uuidFromPgtype(row.expenseID),
		Payload:        payload,
		SubjectPerson:  subject,
		SubjectExpense: subjectExpense,
		MyEffectMinor:  myEffect,
		CreatedAt:      timeFromPgtype(row.createdAt),
		Read:           row.readAt.Valid,
	}, nil
}

func textFromPgtype(value pgtype.Text) string {
	if !value.Valid {
		return ""
	}

	return value.String
}

func personFromActivityColumns(id pgtype.UUID, hasIdentity bool, email pgtype.Text, name pgtype.Text, avatarURL pgtype.Text, defaultCurrency pgtype.Text, createdByUserID pgtype.UUID, createdAt pgtype.Timestamptz, updatedAt pgtype.Timestamptz, deletedAt pgtype.Timestamptz) domainuser.User {
	return domainuser.User{
		ID:              uuidFromPgtype(id),
		HasIdentity:     hasIdentity,
		Email:           textFromPgtype(email),
		Name:            textFromPgtype(name),
		AvatarURL:       textFromPgtype(avatarURL),
		DefaultCurrency: textFromPgtype(defaultCurrency),
		CreatedByUserID: uuidFromPgtype(createdByUserID),
		CreatedAt:       timeFromPgtype(createdAt),
		UpdatedAt:       timeFromPgtype(updatedAt),
		DeletedAt:       timeFromPgtype(deletedAt),
	}
}
