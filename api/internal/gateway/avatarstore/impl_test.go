package avatarstore_test

import (
	"context"
	"io"
	"os"
	"path/filepath"
	"testing"

	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	"github.com/pl3lee/chipin/api/internal/gateway/avatarstore"
	"github.com/stretchr/testify/require"
)

func TestAvatarStoreSavesUnderAvatarsAndOpensByID(t *testing.T) {
	t.Parallel()

	uploadDir := t.TempDir()
	store := avatarstore.NewAvatarStore(uploadDir)
	jpegID := uuid.MustParse("0195df03-b401-7000-8000-00000000b001")
	pngID := uuid.MustParse("0195df03-b401-7000-8000-00000000b002")

	require.NoError(t, store.Save(context.Background(), jpegID, domainavatar.Image{
		Format: domainavatar.FormatJPEG,
		Data:   []byte("jpeg-bytes"),
	}))
	require.NoError(t, store.Save(context.Background(), pngID, domainavatar.Image{
		Format: domainavatar.FormatPNG,
		Data:   []byte("png-bytes"),
	}))

	written, err := os.ReadFile(filepath.Join(uploadDir, "avatars", jpegID.String()+".jpg"))
	require.NoError(t, err)
	require.Equal(t, []byte("jpeg-bytes"), written)

	opened, err := store.Open(context.Background(), jpegID)
	require.NoError(t, err)
	defer func() { require.NoError(t, opened.Reader.Close()) }()
	require.Equal(t, "image/jpeg", opened.ContentType)
	content, err := io.ReadAll(opened.Reader)
	require.NoError(t, err)
	require.Equal(t, []byte("jpeg-bytes"), content)

	openedPNG, err := store.Open(context.Background(), pngID)
	require.NoError(t, err)
	defer func() { require.NoError(t, openedPNG.Reader.Close()) }()
	require.Equal(t, "image/png", openedPNG.ContentType)
	content, err = io.ReadAll(openedPNG.Reader)
	require.NoError(t, err)
	require.Equal(t, []byte("png-bytes"), content)
}

func TestAvatarStoreOpenMissingIsNotFound(t *testing.T) {
	t.Parallel()

	store := avatarstore.NewAvatarStore(t.TempDir())
	_, err := store.Open(context.Background(), uuid.MustParse("0195df03-b401-7000-8000-00000000b003"))
	require.ErrorIs(t, err, domainavatar.ErrNotFound)
}

func TestAvatarStoreDeleteRemovesLocalFilesAndIgnoresMissing(t *testing.T) {
	t.Parallel()

	store := avatarstore.NewAvatarStore(t.TempDir())
	id := uuid.MustParse("0195df03-b401-7000-8000-00000000b004")
	require.NoError(t, store.Save(context.Background(), id, domainavatar.Image{
		Format: domainavatar.FormatPNG,
		Data:   []byte("png-bytes"),
	}))

	require.NoError(t, store.Delete(context.Background(), id))
	_, err := store.Open(context.Background(), id)
	require.ErrorIs(t, err, domainavatar.ErrNotFound)
	require.NoError(t, store.Delete(context.Background(), id))
}
