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

// DeleteResult carries what the deletion removed outside the database: the
// receipt files of the expenses that went with the person's private groups.
type DeleteResult struct {
	ReceiptPaths []string
}
