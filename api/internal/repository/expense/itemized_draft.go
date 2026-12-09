package expense

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

func (r *ExpenseRepositoryImpl) CreateItemizedDraft(ctx context.Context, groupID, actorID uuid.UUID, build func([]domainuser.User) (domainexpense.ItemizedDraftRecord, error)) (domainexpense.ItemizedDraftRecord, error) {
	var record domainexpense.ItemizedDraftRecord
	err := r.withDraftGroup(ctx, groupID, actorID, func(queries *sqlc.Queries, roster []domainuser.User) error {
		var err error
		record, err = build(roster)
		if err != nil {
			return err
		}
		state, err := json.Marshal(record.Draft)
		if err != nil {
			return fmt.Errorf("encode draft: %w", err)
		}
		return queries.InsertItemizedExpenseDraft(ctx, sqlc.InsertItemizedExpenseDraftParams{
			ID: pgtypeUUID(record.ID), GroupID: pgtypeUUID(groupID), CreatorID: pgtypeUUID(actorID),
			State: state, ViaAgent: record.ViaAgent,
		})
	})
	if err != nil {
		return domainexpense.ItemizedDraftRecord{}, fmt.Errorf("create itemized draft: %w", err)
	}
	return record, nil
}

func (r *ExpenseRepositoryImpl) ListItemizedDrafts(ctx context.Context, groupID, actorID uuid.UUID) ([]domainexpense.ItemizedDraftRecord, error) {
	member, err := r.queries.IsGroupMember(ctx, sqlc.IsGroupMemberParams{GroupID: pgtypeUUID(groupID), UserID: pgtypeUUID(actorID)})
	if err != nil {
		return nil, err
	}
	if !member {
		return nil, domainexpense.ErrGroupNotFound
	}
	rows, err := r.queries.ListOpenItemizedExpenseDrafts(ctx, sqlc.ListOpenItemizedExpenseDraftsParams{GroupID: pgtypeUUID(groupID), ActorID: pgtypeUUID(actorID)})
	if err != nil {
		return nil, err
	}
	records := make([]domainexpense.ItemizedDraftRecord, 0, len(rows))
	for _, row := range rows {
		record, err := draftRecord(row)
		if err != nil {
			return nil, err
		}
		records = append(records, record)
	}
	return records, nil
}

func (r *ExpenseRepositoryImpl) GetItemizedDraft(ctx context.Context, groupID, actorID, draftID uuid.UUID) (domainexpense.ItemizedDraftRecord, error) {
	return getDraft(ctx, r.queries, groupID, actorID, draftID)
}

func (r *ExpenseRepositoryImpl) ChangeItemizedDraft(ctx context.Context, groupID, actorID, draftID uuid.UUID, change func(*domainexpense.ItemizedDraftRecord, []domainuser.User) (domainexpense.Expense, domainactivity.NewActivity, error)) (domainexpense.ItemizedDraftRecord, error) {
	var record domainexpense.ItemizedDraftRecord
	err := r.withDraftGroup(ctx, groupID, actorID, func(queries *sqlc.Queries, roster []domainuser.User) error {
		if _, err := queries.LockItemizedExpenseDraft(ctx, sqlc.LockItemizedExpenseDraftParams{ID: pgtypeUUID(draftID), GroupID: pgtypeUUID(groupID)}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainexpense.ErrDraftNotFound
			}
			return err
		}
		var err error
		record, err = getDraft(ctx, queries, groupID, actorID, draftID)
		if err != nil {
			return err
		}
		entry, activity, err := change(&record, roster)
		if err != nil {
			return err
		}
		if entry.ID != uuid.Nil {
			if err := insertExpense(ctx, queries, entry); err != nil {
				return err
			}
			if err := r.record(ctx, queries, activity); err != nil {
				return err
			}
			record.PostedExpenseID = entry.ID
		}
		return saveDraft(ctx, queries, record)
	})
	if err != nil {
		return domainexpense.ItemizedDraftRecord{}, fmt.Errorf("change itemized draft: %w", err)
	}
	return record, nil
}

func (r *ExpenseRepositoryImpl) withDraftGroup(ctx context.Context, groupID, actorID uuid.UUID, fn func(*sqlc.Queries, []domainuser.User) error) error {
	return r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		// Membership changes and account deletion take this same lock. It
		// also serializes draft changes until their ledger write commits.
		if _, err := queries.LockGroup(ctx, pgtypeUUID(groupID)); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainexpense.ErrGroupNotFound
			}
			return err
		}
		scoped := ExpenseRepositoryImpl{queries: queries}
		ids, err := scoped.ListGroupMemberIDs(ctx, groupID)
		if err != nil {
			return err
		}
		if !slices.Contains(ids, actorID) {
			return domainexpense.ErrGroupNotFound
		}
		roster, err := scoped.ListPeopleByIDs(ctx, ids)
		if err != nil {
			return err
		}
		return fn(queries, roster)
	})
}

// ReassignItemizedDraftPersonTx preserves claims when someone claims a
// name-only placeholder. It runs before the placeholder is deleted.
func ReassignItemizedDraftPersonTx(ctx context.Context, queries *sqlc.Queries, from, to uuid.UUID) error {
	rows, err := queries.LockItemizedExpenseDraftsNamingPerson(ctx, pgtypeUUID(from))
	if err != nil {
		return err
	}
	for _, row := range rows {
		record, err := draftRecord(row)
		if err != nil {
			return err
		}
		record.Draft.ReassignPerson(from, to)
		if err := saveDraft(ctx, queries, record); err != nil {
			return err
		}
	}
	return nil
}

func saveDraft(ctx context.Context, queries *sqlc.Queries, record domainexpense.ItemizedDraftRecord) error {
	state, err := json.Marshal(record.Draft)
	if err != nil {
		return fmt.Errorf("encode draft: %w", err)
	}
	return queries.UpdateItemizedExpenseDraft(ctx, sqlc.UpdateItemizedExpenseDraftParams{
		ID: pgtypeUUID(record.ID), State: state, PostedExpenseID: pgtypeUUID(record.PostedExpenseID), Cancelled: record.Cancelled,
	})
}

func getDraft(ctx context.Context, queries *sqlc.Queries, groupID, actorID, draftID uuid.UUID) (domainexpense.ItemizedDraftRecord, error) {
	row, err := queries.GetItemizedExpenseDraft(ctx, sqlc.GetItemizedExpenseDraftParams{ID: pgtypeUUID(draftID), GroupID: pgtypeUUID(groupID), ActorID: pgtypeUUID(actorID)})
	if errors.Is(err, pgx.ErrNoRows) {
		return domainexpense.ItemizedDraftRecord{}, domainexpense.ErrDraftNotFound
	}
	if err != nil {
		return domainexpense.ItemizedDraftRecord{}, err
	}
	return draftRecord(row)
}

func draftRecord(row sqlc.ItemizedExpenseDraft) (domainexpense.ItemizedDraftRecord, error) {
	record := domainexpense.ItemizedDraftRecord{
		ID: uuidFromPgtype(row.ID), CreatorID: uuidFromPgtype(row.CreatorID), ViaAgent: row.ViaAgent,
		PostedExpenseID: uuidFromPgtype(row.PostedExpenseID), Cancelled: row.Cancelled,
	}
	if err := json.Unmarshal(row.State, &record.Draft); err != nil {
		return domainexpense.ItemizedDraftRecord{}, fmt.Errorf("decode draft: %w", err)
	}
	record.Draft.RestoreSharedClaims()
	return record, nil
}
