// Package receiptstore stores expense receipt files on the local filesystem
// under UPLOAD_DIR.
package receiptstore

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"

	"github.com/google/uuid"
)

const MaxBytes int64 = 10 << 20

type SaveInput struct {
	ExpenseID uuid.UUID
	Data      []byte
}

type Saved struct {
	Path        string
	ContentType string
}

type ReceiptStoreImpl struct {
	dir string
}

func NewReceiptStore(dir string) *ReceiptStoreImpl {
	return &ReceiptStoreImpl{dir: dir}
}

// Save sniffs the file type and writes the receipt to a path no other upload
// uses, so the reference the database already holds keeps pointing at a file.
// The caller deletes the file it replaces once the new reference is committed.
func (s *ReceiptStoreImpl) Save(ctx context.Context, input SaveInput) (Saved, error) {
	if len(input.Data) == 0 {
		return Saved{}, fmt.Errorf("save receipt: %w", ErrEmpty)
	}
	contentType, extension, ok := DetectContentType(input.Data)
	if !ok {
		return Saved{}, fmt.Errorf("save receipt: %w", ErrUnsupportedContentType)
	}
	if int64(len(input.Data)) > MaxBytes {
		return Saved{}, fmt.Errorf("save receipt: %w", ErrTooLarge)
	}
	if err := os.MkdirAll(s.dir, 0o750); err != nil {
		return Saved{}, fmt.Errorf("create upload dir: %w", err)
	}
	name := input.ExpenseID.String() + "-" + uuid.NewString() + extension //nolint:forbidigo // not a row ID
	if err := os.WriteFile(s.path(name), input.Data, 0o640); err != nil {
		return Saved{}, fmt.Errorf("write receipt: %w", err)
	}

	return Saved{Path: name, ContentType: contentType}, nil
}

func (s *ReceiptStoreImpl) Open(ctx context.Context, path string) (io.ReadCloser, error) {
	file, err := os.Open(s.path(path))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, fmt.Errorf("open receipt: %w", ErrNotFound)
		}

		return nil, fmt.Errorf("open receipt: %w", err)
	}

	return file, nil
}

// Delete removes one stored receipt file. A missing file is not an error.
func (s *ReceiptStoreImpl) Delete(ctx context.Context, path string) error {
	if strings.TrimSpace(path) == "" {
		return nil
	}
	if err := os.Remove(s.path(path)); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("delete receipt: %w", err)
	}

	return nil
}

func (s *ReceiptStoreImpl) path(name string) string {
	return filepath.Join(s.dir, filepath.Base(name))
}

// DetectContentType sniffs a receipt's bytes. PDF and HEIC magic bytes are
// checked before http.DetectContentType, which does not know HEIC.
func DetectContentType(data []byte) (string, string, bool) {
	if len(data) == 0 {
		return "", "", false
	}
	if bytes.HasPrefix(data, []byte("%PDF-")) {
		return "application/pdf", ".pdf", true
	}
	if isHEIC(data) {
		return "image/heic", ".heic", true
	}

	switch http.DetectContentType(data) {
	case "image/jpeg":
		return "image/jpeg", ".jpg", true
	case "image/png":
		return "image/png", ".png", true
	case "image/webp":
		return "image/webp", ".webp", true
	case "application/pdf":
		return "application/pdf", ".pdf", true
	default:
		return "", "", false
	}
}

func isHEIC(data []byte) bool {
	if len(data) < 12 || !bytes.Equal(data[4:8], []byte("ftyp")) {
		return false
	}
	switch strings.TrimSpace(string(data[8:12])) {
	case "heic", "heix", "heim", "heis", "hevc", "hevx", "hevm", "hevs", "mif1", "msf1":
		return true
	default:
		return false
	}
}
