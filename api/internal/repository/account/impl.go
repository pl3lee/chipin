package account

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type AccountRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
}

func NewAccountRepository(queries *sqlc.Queries, transactor repositorydb.Transactor) *AccountRepositoryImpl {
	return &AccountRepositoryImpl{queries: queries, transactor: transactor}
}

// DeleteAccount removes the person's private groups, keys, agent connections,
// recurring schedules and activity read state, then turns the person row into a
// deleted person. It runs in one transaction: either every record the deletion
// touches goes, or none does.
//
// Shared records stay: expenses, splits, payments, comments, conversions,
// friendships, group memberships, activity and receipts on those expenses keep
// naming the person, so other people's balances do not move.
func (r *AccountRepositoryImpl) DeleteAccount(ctx context.Context, input domainaccount.DeleteInput) (domainaccount.DeleteResult, error) {
	var result domainaccount.DeleteResult

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if _, err := queries.LockAccount(ctx, pgtypeUUID(input.UserID)); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainaccount.ErrPersonNotFound
			}

			return fmt.Errorf("lock account: %w", err)
		}

		// The recurring runner locks the schedule row first and then writes the
		// instance into the group, so the schedule goes before the group locks:
		// the deletion's own schedules wait here without holding a group.
		if err := queries.DeleteRecurringSchedulesForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete recurring schedules: %w", err)
		}

		if _, err := queries.LockMemberGroups(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("lock member groups: %w", err)
		}

		privateGroupIDs, err := queries.ListPrivateGroupIDs(ctx, pgtypeUUID(input.UserID))
		if err != nil {
			return fmt.Errorf("list private groups: %w", err)
		}

		if len(privateGroupIDs) > 0 {
			receiptPaths, receiptErr := queries.ListReceiptPathsForGroups(ctx, privateGroupIDs)
			if receiptErr != nil {
				return fmt.Errorf("list receipts of private groups: %w", receiptErr)
			}
			result.ReceiptPaths = textStrings(receiptPaths)

			if deleteErr := queries.DeleteGroups(ctx, privateGroupIDs); deleteErr != nil {
				return fmt.Errorf("delete private groups: %w", deleteErr)
			}
		}

		if err := queries.DeleteActivityRecipientsForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete activity read state: %w", err)
		}
		if err := queries.DeleteAgentRegistrationsForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete agent connections: %w", err)
		}
		if err := queries.DeleteAPIKeysForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete api keys: %w", err)
		}

		deleted, err := queries.MarkPersonDeleted(ctx, sqlc.MarkPersonDeletedParams{
			ID:              pgtypeUUID(input.UserID),
			Name:            domainuser.DeletedPersonName,
			DefaultCurrency: domainuser.DefaultCurrency,
			DeletedAt:       pgtypeTimestamptz(input.DeletedAt),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainaccount.ErrPersonNotFound
			}

			return fmt.Errorf("mark person deleted: %w", err)
		}
		if uuidFromPgtype(deleted.ID) == uuid.Nil {
			return domainaccount.ErrPersonNotFound
		}

		return nil
	})
	if txErr != nil {
		return domainaccount.DeleteResult{}, txErr
	}

	return result, nil
}
