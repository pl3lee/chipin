package mcp

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
)

const DefaultListLimit = 25

const MaxListLimit = 100

type activityCursorBody struct {
	CreatedAt string `json:"created_at"`
	ID        string `json:"id"`
}

func encodeActivityCursor(cursor domainactivity.Cursor) (string, error) {
	data, err := json.Marshal(activityCursorBody{
		CreatedAt: cursor.CreatedAt.UTC().Format(time.RFC3339Nano),
		ID:        cursor.ID.String(),
	})
	if err != nil {
		return "", fmt.Errorf("encode cursor: %w", err)
	}

	return base64.RawURLEncoding.EncodeToString(data), nil
}

func decodeActivityCursor(raw string) (*domainactivity.Cursor, error) {
	data, err := base64.RawURLEncoding.DecodeString(raw)
	if err != nil {
		return nil, badArgErrorf("cursor is invalid: it is the next_cursor of a previous list_activity result")
	}
	var body activityCursorBody
	if err := json.Unmarshal(data, &body); err != nil {
		return nil, badArgErrorf("cursor is invalid: it is the next_cursor of a previous list_activity result")
	}
	createdAt, err := time.Parse(time.RFC3339Nano, body.CreatedAt)
	if err != nil {
		return nil, badArgErrorf("cursor is invalid: it is the next_cursor of a previous list_activity result")
	}
	id, err := uuid.Parse(body.ID)
	if err != nil {
		return nil, badArgErrorf("cursor is invalid: it is the next_cursor of a previous list_activity result")
	}

	return &domainactivity.Cursor{CreatedAt: createdAt, ID: id}, nil
}

func listLimit(requested int) (int, error) {
	switch {
	case requested == 0:
		return DefaultListLimit, nil
	case requested < 1 || requested > MaxListLimit:
		return 0, badArgErrorf("limit must be between 1 and %d", MaxListLimit)
	default:
		return requested, nil
	}
}
