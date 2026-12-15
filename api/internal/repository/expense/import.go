package expense

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type PersonCreator interface {
	CreatePersonTx(ctx context.Context, queries *sqlc.Queries, person domainuser.User) (domainuser.User, error)
}

type MemberAdder interface {
	AddMemberTx(ctx context.Context, queries *sqlc.Queries, input domaingroup.MemberAdd) (domaingroup.Group, error)
}

// ImportExpenses commits placeholders, memberships, expenses and activities together; the activity recipients are the group roster read inside the transaction, so record.Recipients is ignored.
func (r *ExpenseRepositoryImpl) ImportExpenses(ctx context.Context, inputs []domainexpense.Expense, record domainactivity.NewActivity, people domainexpense.ImportPeople) error {
	if len(inputs) == 0 {
		return nil
	}

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := lockImportPeople(ctx, queries, record, people.ExistingIDs); err != nil {
			return err
		}
		for _, placeholder := range people.Placeholders {
			person, err := r.personCreator.CreatePersonTx(ctx, queries, placeholder)
			if err != nil {
				return err
			}
			if _, err := r.memberAdder.AddMemberTx(ctx, queries, domaingroup.MemberAdd{
				GroupID:     record.GroupID,
				Person:      person,
				ActorUserID: record.ActorUserID,
				ViaAgent:    record.ViaAgent,
				JoinedAt:    record.CreatedAt,
			}); err != nil {
				return err
			}
		}
		for _, input := range inputs {
			if err := insertExpense(ctx, queries, input); err != nil {
				return err
			}
		}
		recipients, err := queries.ListGroupMemberIDs(ctx, pgtypeUUID(record.GroupID))
		if err != nil {
			return err
		}
		record.Recipients = make([]uuid.UUID, 0, len(recipients))
		for _, recipient := range recipients {
			record.Recipients = append(record.Recipients, uuidFromPgtype(recipient))
		}

		return r.record(ctx, queries, record)
	})
	if txErr != nil {
		return fmt.Errorf("import expenses: %w", txErr)
	}
	return nil
}

// A mapping was prepared before opening the transaction. Lock the active
// memberships and people so a concurrent removal cannot invalidate it.
func lockImportPeople(ctx context.Context, queries *sqlc.Queries, record domainactivity.NewActivity, people []uuid.UUID) error {
	groupID := pgtypeUUID(record.GroupID)
	if _, err := queries.LockGroup(ctx, groupID); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domaingroup.ErrGroupNotFound
		}
		return err
	}

	actorID := pgtypeUUID(record.ActorUserID)
	requested := make([]pgtype.UUID, 1, len(people)+1)
	requested[0] = actorID
	for _, id := range people {
		requested = append(requested, pgtypeUUID(id))
	}
	locked, err := queries.LockGroupImportPeople(ctx, sqlc.LockGroupImportPeopleParams{
		GroupID:   groupID,
		PersonIds: requested,
	})
	if err != nil {
		return err
	}
	if !slices.Contains(locked, actorID) {
		return domaingroup.ErrGroupNotFound
	}
	for _, id := range requested[1:] {
		if !slices.Contains(locked, id) {
			return domainexpense.ErrImportMembershipChanged
		}
	}
	return nil
}
