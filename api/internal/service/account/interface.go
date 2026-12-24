// Package account deletes a person's account. It keeps the records other people
// share with that person, and removes everything that only belongs to them.
package account

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainaccount "github.com/pl3lee/chipin/api/internal/domain/account"
)

// AccountRepository runs the deletion in one database transaction and returns
// what has to be removed outside it. It also owns the Apple revocation queue:
// the tokens are copied while the deletion commits and retried afterwards.
type AccountRepository interface {
	DeleteAccount(ctx context.Context, input domainaccount.DeleteInput) (domainaccount.DeleteResult, error)
	ListPendingAppleTokenRevocations(ctx context.Context) ([]domainaccount.AppleTokenRevocation, error)
	DeleteAppleTokenRevocation(ctx context.Context, id uuid.UUID) error
	RecordAppleTokenRevocationFailure(ctx context.Context, id uuid.UUID, attemptedAt time.Time) error
	DeleteStaleAppleTokenRevocations(ctx context.Context, olderThan time.Time) (int64, error)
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

// AvatarStore deletes the local profile photo file of a deleted person.
type AvatarStore interface {
	Delete(ctx context.Context, id uuid.UUID) error
}

// AppleTokenRevoker trades a stored Apple refresh token for the end of this
// server's access to the person's Apple account.
type AppleTokenRevoker interface {
	RevokeRefreshToken(ctx context.Context, clientID string, refreshToken string) error
}

const (
	// appleRevocationRetryInterval is how often the worker drains the queue.
	appleRevocationRetryInterval = 5 * time.Minute
	// appleRevocationGiveUpAfter bounds the retries: an Apple outage is worth
	// waiting out, a token Apple refuses for a week is not.
	appleRevocationGiveUpAfter = 7 * 24 * time.Hour
	// appleRevocationRequestTimeout bounds the delete request's own Apple calls;
	// the worker retries whatever does not finish in time.
	appleRevocationRequestTimeout = 3 * time.Second
)

type DeleteAccountInput struct {
	UserID uuid.UUID
}

type DeleteAccountOutput struct {
	Deleted domainaccount.DeleteResult
}
