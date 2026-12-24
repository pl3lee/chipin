package account

import (
	"time"

	"github.com/google/uuid"
)

// DeleteInput names the person whose account goes and when the deletion is
// recorded, so one clock decides every timestamp the transaction writes.
type DeleteInput struct {
	UserID    uuid.UUID
	DeletedAt time.Time
}

// AppleTokenRevocation is one Apple refresh token the server still has to tell
// Apple to revoke. The person's identity row is gone, so this is the only copy.
type AppleTokenRevocation struct {
	ID            uuid.UUID
	UserID        uuid.UUID
	ClientID      string
	RefreshToken  string
	CreatedAt     time.Time
	Attempts      int32
	LastAttemptAt *time.Time
}

// DeleteResult carries what the deletion removed outside the database: the
// receipt files of the expenses that went with the person's private groups, the
// avatar URL it cleared, and the Apple tokens queued in the same transaction.
type DeleteResult struct {
	ReceiptPaths          []string
	AvatarURL             string
	AppleTokenRevocations []AppleTokenRevocation
}
