package activity

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type ActivityRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewActivityRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *ActivityRepositoryImpl {
	return &ActivityRepositoryImpl{queries: queries, transactor: transactor}
}

// Record stores an activity and its recipients in one transaction of its own.
func (r *ActivityRepositoryImpl) Record(ctx context.Context, input domainactivity.NewActivity) (domainactivity.Activity, error) {
	var recorded domainactivity.Activity

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		var recordErr error
		recorded, recordErr = r.RecordTx(ctx, queries, input)
		return recordErr
	})
	if txErr != nil {
		return domainactivity.Activity{}, fmt.Errorf("record activity: %w", txErr)
	}

	return recorded, nil
}

// RecordTx stores the activity through queries bound to a caller's transaction,
// so a feature repository can write the activity atomically with the change it
// describes.
func (r *ActivityRepositoryImpl) RecordTx(ctx context.Context, queries *sqlc.Queries, input domainactivity.NewActivity) (domainactivity.Activity, error) {
	if !input.Kind.Valid() {
		return domainactivity.Activity{}, fmt.Errorf("record activity: %w", domainactivity.ErrInvalidKind)
	}

	recipients := input.RecipientsWithActor()
	if len(recipients) == 0 {
		return domainactivity.Activity{}, fmt.Errorf("record activity: %w", domainactivity.ErrNoRecipients)
	}

	payload, err := marshalPayload(input.Payload)
	if err != nil {
		return domainactivity.Activity{}, fmt.Errorf("record activity: %w", err)
	}

	row, err := queries.CreateActivity(ctx, sqlc.CreateActivityParams{
		ID:          pgtypeUUID(input.ID),
		ActorUserID: pgtypeUUID(input.ActorUserID),
		ViaAgent:    input.ViaAgent,
		Kind:        string(input.Kind),
		GroupID:     pgtypeUUID(input.GroupID),
		ExpenseID:   pgtypeUUID(input.ExpenseID),
		Payload:     payload,
		CreatedAt:   pgtypeTimestamptz(input.CreatedAt),
	})
	if err != nil {
		return domainactivity.Activity{}, fmt.Errorf("create activity: %w", err)
	}

	for _, recipientID := range recipients {
		readAt := pgtype.Timestamptz{}
		pushState := pushStatePending
		if recipientID == input.ActorUserID {
			readAt = pgtypeTimestamptz(input.CreatedAt)
			pushState = pushStateNone
		}

		if err := queries.AddActivityRecipient(ctx, sqlc.AddActivityRecipientParams{
			ActivityID: pgtypeUUID(input.ID),
			UserID:     pgtypeUUID(recipientID),
			ReadAt:     readAt,
			PushState:  pushState,
		}); err != nil {
			return domainactivity.Activity{}, fmt.Errorf("add activity recipient: %w", err)
		}
	}

	return toDomainActivity(row)
}

// RedactCommentTx removes a deleted comment's text from its activity and
// skips that activity's pending push rows, inside the caller's transaction.
func (r *ActivityRepositoryImpl) RedactCommentTx(ctx context.Context, queries *sqlc.Queries, expenseID, commentID uuid.UUID) error {
	return queries.RedactCommentActivity(ctx, sqlc.RedactCommentActivityParams{
		ExpenseID: pgtypeUUID(expenseID),
		CommentID: commentID.String(),
	})
}
