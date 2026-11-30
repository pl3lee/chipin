// Package account deletes a person's account. It keeps the records other people
// share with that person, and removes everything that only belongs to them.
package account

import (
	"context"

	"github.com/google/uuid"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
)

// AccountRepository runs the deletion in one database transaction and returns
// what has to be removed outside it.
type AccountRepository interface {
	DeleteAccount(ctx context.Context, input domainaccount.DeleteInput) (domainaccount.DeleteResult, error)
}

// SessionRepository lives outside PostgreSQL: sessions are Redis records, so
// deleting them cannot join the deletion transaction.
type SessionRepository interface {
	RevokeSessionsForUser(ctx context.Context, userID uuid.UUID) error
}

// ReceiptStore deletes the receipt files of the expenses that go with the
// person's private groups.
type ReceiptStore interface {
	Delete(ctx context.Context, path string) error
}

type DeleteAccountInput struct {
	UserID uuid.UUID
}

type DeleteAccountOutput struct {
	Deleted domainaccount.DeleteResult
}
