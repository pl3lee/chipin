package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"

	receiptstore "github.com/pl3lee/chipin/api/internal/gateway/receiptstore"
	"github.com/stretchr/testify/require"
)

func TestDeleteReceiptsRemovesTheFilesOfDeletedExpenses(t *testing.T) {
	dir := t.TempDir()
	receipts := receiptstore.NewReceiptStore(dir)
	require.NoError(t, os.WriteFile(filepath.Join(dir, "receipt.png"), []byte("png"), 0o600))
	deleteReceipts(context.Background(), receipts, []string{"receipt.png", "already-gone.png"})
	_, err := os.Stat(filepath.Join(dir, "receipt.png"))
	require.ErrorIs(t, err, os.ErrNotExist)
}
