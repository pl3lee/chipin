package expense

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
)

type listCursorBody struct {
	Date              string `json:"date"`
	CreatedAt         string `json:"created_at"`
	ID                string `json:"id"`
	PendingItemClaims bool   `json:"pending_item_claims,omitempty"`
}

// EncodeListCursor renders a list position as the opaque cursor a list response
// returns: base64url JSON, the same wire format on every edge.
func EncodeListCursor(cursor Cursor) (string, error) {
	data, err := json.Marshal(listCursorBody{
		Date:              cursor.Date.Format(time.DateOnly),
		CreatedAt:         cursor.CreatedAt.UTC().Format(time.RFC3339Nano),
		ID:                cursor.ID.String(),
		PendingItemClaims: cursor.PendingItemClaims,
	})
	if err != nil {
		return "", fmt.Errorf("encode cursor: %w", err)
	}

	return base64.RawURLEncoding.EncodeToString(data), nil
}

// DecodeListCursor reads the next_cursor of a previous list page. It returns
// ErrListCursor for anything EncodeListCursor did not produce.
func DecodeListCursor(raw string) (*Cursor, error) {
	data, err := base64.RawURLEncoding.DecodeString(strings.TrimSpace(raw))
	if err != nil {
		return nil, ErrListCursor
	}
	var body listCursorBody
	if decodeErr := json.Unmarshal(data, &body); decodeErr != nil {
		return nil, ErrListCursor
	}
	date, err := time.Parse(time.DateOnly, body.Date)
	if err != nil {
		return nil, ErrListCursor
	}
	createdAt, err := time.Parse(time.RFC3339Nano, body.CreatedAt)
	if err != nil {
		return nil, ErrListCursor
	}
	id, err := uuid.Parse(body.ID)
	if err != nil {
		return nil, ErrListCursor
	}

	return &Cursor{Date: date, CreatedAt: createdAt, ID: id, PendingItemClaims: body.PendingItemClaims}, nil
}
