// Package avatarstore stores profile photos on the local filesystem under
// UPLOAD_DIR/avatars.
package avatarstore

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"

	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
)

type AvatarStoreImpl struct {
	dir string
}

func NewAvatarStore(uploadDir string) *AvatarStoreImpl {
	return &AvatarStoreImpl{dir: filepath.Join(uploadDir, "avatars")}
}

func (s *AvatarStoreImpl) Save(ctx context.Context, id uuid.UUID, image domainavatar.Image) error {
	if id == uuid.Nil {
		return errors.New("save avatar: missing id")
	}
	extension := image.Format.Extension()
	if extension == "" {
		return fmt.Errorf("save avatar: unsupported format %q", image.Format)
	}
	if len(image.Data) == 0 {
		return errors.New("save avatar: empty image")
	}
	if err := os.MkdirAll(s.dir, 0o750); err != nil {
		return fmt.Errorf("create avatar dir: %w", err)
	}
	if err := os.WriteFile(s.path(id, extension), image.Data, 0o640); err != nil {
		return fmt.Errorf("write avatar: %w", err)
	}

	return nil
}

func (s *AvatarStoreImpl) Open(ctx context.Context, id uuid.UUID) (domainavatar.File, error) {
	for _, format := range []domainavatar.Format{domainavatar.FormatJPEG, domainavatar.FormatPNG} {
		file, err := os.Open(s.path(id, format.Extension()))
		if err == nil {
			return domainavatar.File{ContentType: format.ContentType(), Reader: file}, nil
		}
		if !errors.Is(err, os.ErrNotExist) {
			return domainavatar.File{}, fmt.Errorf("open avatar: %w", err)
		}
	}

	return domainavatar.File{}, fmt.Errorf("open avatar: %w", domainavatar.ErrNotFound)
}

func (s *AvatarStoreImpl) Delete(ctx context.Context, id uuid.UUID) error {
	if id == uuid.Nil {
		return nil
	}
	for _, format := range []domainavatar.Format{domainavatar.FormatJPEG, domainavatar.FormatPNG} {
		if err := os.Remove(s.path(id, format.Extension())); err != nil && !errors.Is(err, os.ErrNotExist) {
			return fmt.Errorf("delete avatar: %w", err)
		}
	}

	return nil
}

func (s *AvatarStoreImpl) path(id uuid.UUID, extension string) string {
	return filepath.Join(s.dir, filepath.Base(id.String()+extension))
}
