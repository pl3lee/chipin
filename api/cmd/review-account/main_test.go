package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

func TestHashPassword(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		input     string
		wantError bool
	}{
		{name: "one line", input: "review password\n"},
		{name: "a file without a line ending", input: "review password"},
		{name: "a windows line ending", input: "review password\r\n"},
		{name: "the bcrypt limit", input: strings.Repeat("a", 72) + "\n"},
		{name: "empty input", input: "", wantError: true},
		{name: "only a line ending", input: "\n", wantError: true},
		{name: "past the bcrypt limit", input: strings.Repeat("a", 73) + "\n", wantError: true},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			hash, err := hashPassword(strings.NewReader(test.input))
			if test.wantError {
				require.Error(t, err)
				return
			}
			require.NoError(t, err)

			cost, err := bcrypt.Cost([]byte(hash))
			require.NoError(t, err)
			require.Equal(t, bcryptCost, cost)
			require.NoError(t, bcrypt.CompareHashAndPassword([]byte(hash), []byte(strings.TrimRight(test.input, "\r\n"))))
		})
	}
}

func TestEnvLineQuotesTheHash(t *testing.T) {
	t.Parallel()

	hash, err := hashPassword(strings.NewReader("review password"))
	require.NoError(t, err)

	line := envLine(hash)
	require.Equal(t, "REVIEW_ACCOUNT_PASSWORD_HASH='"+hash+"'", line)
	require.Contains(t, line, "$2a$12$")
	require.True(t, strings.HasPrefix(line, "REVIEW_ACCOUNT_PASSWORD_HASH='"))
	require.True(t, strings.HasSuffix(line, "'"))
}

func TestDeleteReceiptsRemovesTheFilesOfDeletedExpenses(t *testing.T) {
	t.Parallel()

	dir := t.TempDir()
	receipts := receiptstore.NewReceiptStore(dir)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "receipt.png"), []byte("png"), 0o600))

	deleteReceipts(context.Background(), receipts, []string{"receipt.png", "already-gone.png"})

	_, err := os.Stat(filepath.Join(dir, "receipt.png"))
	require.ErrorIs(t, err, os.ErrNotExist)
}
