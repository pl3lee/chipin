package expense_test

import (
	"encoding/base64"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/stretchr/testify/require"
)

func TestListCursorRoundTrip(t *testing.T) {
	t.Parallel()

	cursor := expense.Cursor{
		Date:              time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC),
		CreatedAt:         time.Date(2026, time.November, 20, 10, 0, 0, 123000000, time.UTC),
		ID:                uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000004"),
		PendingItemClaims: true,
	}

	encoded, err := expense.EncodeListCursor(cursor)
	require.NoError(t, err)

	decoded, err := expense.DecodeListCursor(encoded)
	require.NoError(t, err)
	require.Equal(t, cursor, *decoded)
	require.True(t, decoded.PendingItemClaims)
}

func TestDecodeListCursorRejectsAnythingElse(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name string
		raw  string
	}{
		{name: "not base64", raw: "not-a-cursor"},
		{name: "empty", raw: ""},
		{name: "not json", raw: base64.RawURLEncoding.EncodeToString([]byte("date"))},
		{name: "missing fields", raw: base64.RawURLEncoding.EncodeToString([]byte(`{"date":"2026-11-20"}`))},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := expense.DecodeListCursor(tt.raw)
			require.ErrorIs(t, err, expense.ErrListCursor)
		})
	}
}
