package account

import (
	"context"
	"errors"
	"fmt"
	"time"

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
// recurring schedules, push devices and activity read state, then turns the
// person row into a deleted person. It runs in one transaction: either every
// record the deletion touches goes, or none does.
//
// Shared records stay: expenses, splits, payments, comments, conversions,
// friendships, group memberships, activity and receipts on those expenses keep
// naming the person, so other people's balances do not move.
func (r *AccountRepositoryImpl) DeleteAccount(ctx context.Context, input domainaccount.DeleteInput) (domainaccount.DeleteResult, error) {
	var result domainaccount.DeleteResult

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		locked, err := queries.LockAccount(ctx, pgtypeUUID(input.UserID))
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domainaccount.ErrPersonNotFound
			}

			return fmt.Errorf("lock account: %w", err)
		}
		result.AvatarURL = locked.AvatarUrl
		if err := queries.DeleteBlocksByBlocker(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete blocks: %w", err)
		}

		// The recurring runner locks the schedule row first and then writes the
		// instance into the group, so the schedule goes before the group locks:
		// the deletion's own schedules wait here without holding a group.
		if err := queries.DeleteRecurringSchedulesForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete recurring schedules: %w", err)
		}

		lockedGroups, err := queries.LockMemberGroups(ctx, pgtypeUUID(input.UserID))
		if err != nil {
			return fmt.Errorf("lock member groups: %w", err)
		}
		if len(lockedGroups) > 0 {
			if _, err := queries.LockGroupPeople(ctx, sqlc.LockGroupPeopleParams{
				UserID:   pgtypeUUID(input.UserID),
				GroupIds: lockedGroups,
			}); err != nil {
				return fmt.Errorf("lock group people: %w", err)
			}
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

		// The queue comes before the identities it copies from, and both come
		// after the group locks: the deletion never holds a group while waiting
		// for an identity row, and a committed deletion can never lose a token.
		queued, err := queries.QueueAppleTokenRevocationsForUser(ctx, sqlc.QueueAppleTokenRevocationsForUserParams{
			UserID:    pgtypeUUID(input.UserID),
			CreatedAt: pgtypeTimestamptz(input.DeletedAt),
		})
		if err != nil {
			return fmt.Errorf("queue apple token revocations: %w", err)
		}
		result.AppleTokenRevocations = toDomainAppleRevocations(queued)

		if err := queries.DeleteSignInIdentitiesForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete sign-in identities: %w", err)
		}

		if err := queries.DeleteActivityRecipientsForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete activity read state: %w", err)
		}
		if err := queries.DeletePushDevicesForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete push devices: %w", err)
		}
		if err := queries.DeleteOAuthGrantsForUser(ctx, pgtypeUUID(input.UserID)); err != nil {
			return fmt.Errorf("delete agent connections: %w", err)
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

// ListPendingAppleTokenRevocations returns a bounded batch of tokens still to
// revoke, oldest first, so a stuck token cannot starve the rest.
func (r *AccountRepositoryImpl) ListPendingAppleTokenRevocations(ctx context.Context) ([]domainaccount.AppleTokenRevocation, error) {
	rows, err := r.queries.ListPendingAppleTokenRevocations(ctx)
	if err != nil {
		return nil, fmt.Errorf("list pending apple token revocations: %w", err)
	}

	return toDomainAppleRevocations(rows), nil
}

func (r *AccountRepositoryImpl) DeleteAppleTokenRevocation(ctx context.Context, id uuid.UUID) error {
	if err := r.queries.DeleteAppleTokenRevocation(ctx, pgtypeUUID(id)); err != nil {
		return fmt.Errorf("delete apple token revocation: %w", err)
	}

	return nil
}

func (r *AccountRepositoryImpl) RecordAppleTokenRevocationFailure(ctx context.Context, id uuid.UUID, attemptedAt time.Time) error {
	if err := r.queries.RecordAppleTokenRevocationFailure(ctx, sqlc.RecordAppleTokenRevocationFailureParams{
		ID:          pgtypeUUID(id),
		AttemptedAt: pgtypeTimestamptz(attemptedAt),
	}); err != nil {
		return fmt.Errorf("record apple token revocation failure: %w", err)
	}

	return nil
}

// DeleteStaleAppleTokenRevocations gives up on tokens older than olderThan: a
// bounded retry cannot do more, and the caller logs each one.
func (r *AccountRepositoryImpl) DeleteStaleAppleTokenRevocations(ctx context.Context, olderThan time.Time) (int64, error) {
	deleted, err := r.queries.DeleteStaleAppleTokenRevocations(ctx, pgtypeTimestamptz(olderThan))
	if err != nil {
		return 0, fmt.Errorf("delete stale apple token revocations: %w", err)
	}

	return deleted, nil
}
