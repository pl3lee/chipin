package avatar

import (
	"bytes"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"io"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestNewAvatarServiceGeneratesRandomV4IDs(t *testing.T) {
	t.Parallel()

	service := NewAvatarService(NewAvatarRepositoryMock(t), NewAvatarStoreMock(t))
	first, err := service.newID()
	require.NoError(t, err)
	second, err := service.newID()
	require.NoError(t, err)
	require.Equal(t, uuid.Version(4), first.Version())
	require.Equal(t, uuid.Version(4), second.Version())
	require.NotEqual(t, first, second)
}

func TestSetAvatarSavesReencodesAndReplacesLocalPhoto(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c001")
	newID := uuid.MustParse("0195df03-b401-7000-8000-00000000c002")
	oldID := uuid.MustParse("0195df03-b401-7000-8000-00000000c003")
	now := time.Date(2026, 12, 1, 9, 30, 0, 0, time.UTC)
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)
	service.now = func() time.Time { return now }
	service.newID = func() (uuid.UUID, error) { return newID, nil }

	store.EXPECT().Save(mock.Anything, newID, mock.MatchedBy(func(image domainavatar.Image) bool {
		return image.Format == domainavatar.FormatPNG && len(image.Data) > 0
	})).Return(nil).Once()
	repository.EXPECT().SetUserAvatar(mock.Anything, domainuser.AvatarUpdate{
		UserID:    userID,
		AvatarURL: domainavatar.LocalURL(newID),
		UpdatedAt: now,
	}).Return(domainavatar.LocalURL(oldID), nil).Once()
	store.EXPECT().Delete(mock.Anything, oldID).Return(nil).Once()

	require.NoError(t, service.SetAvatar(t.Context(), SetAvatarInput{UserID: userID, Data: avatarTestPNG(t)}))
}

func TestSetAvatarRejectsInvalidImageWithoutTouchingStorageOrProfile(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c004")
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)

	err := service.SetAvatar(t.Context(), SetAvatarInput{UserID: userID, Data: []byte("not an image")})
	require.ErrorIs(t, err, domainavatar.ErrUnsupported)
}

func TestSetAvatarDeletesNewFileWhenProfileUpdateFails(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c005")
	newID := uuid.MustParse("0195df03-b401-7000-8000-00000000c006")
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)
	service.newID = func() (uuid.UUID, error) { return newID, nil }

	store.EXPECT().Save(mock.Anything, newID, mock.Anything).Return(nil).Once()
	repository.EXPECT().SetUserAvatar(mock.Anything, mock.Anything).Return("", domainuser.ErrUserNotFound).Once()
	store.EXPECT().Delete(mock.Anything, newID).Return(nil).Once()

	err := service.SetAvatar(t.Context(), SetAvatarInput{UserID: userID, Data: avatarTestPNG(t)})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
}

func TestSetAvatarLeavesExternalProviderURLAlone(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c007")
	newID := uuid.MustParse("0195df03-b401-7000-8000-00000000c008")
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)
	service.newID = func() (uuid.UUID, error) { return newID, nil }

	store.EXPECT().Save(mock.Anything, newID, mock.Anything).Return(nil).Once()
	repository.EXPECT().SetUserAvatar(mock.Anything, mock.Anything).Return("https://images.example.test/old.png", nil).Once()

	require.NoError(t, service.SetAvatar(t.Context(), SetAvatarInput{UserID: userID, Data: avatarTestPNG(t)}))
}

func TestDeleteAvatarClearsAndDeletesLocalPhoto(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c009")
	oldID := uuid.MustParse("0195df03-b401-7000-8000-00000000c00a")
	now := time.Date(2026, 12, 1, 10, 0, 0, 0, time.UTC)
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)
	service.now = func() time.Time { return now }

	repository.EXPECT().SetUserAvatar(mock.Anything, domainuser.AvatarUpdate{
		UserID:    userID,
		AvatarURL: "",
		UpdatedAt: now,
	}).Return(domainavatar.LocalURL(oldID), nil).Once()
	store.EXPECT().Delete(mock.Anything, oldID).Return(nil).Once()

	require.NoError(t, service.DeleteAvatar(t.Context(), DeleteAvatarInput{UserID: userID}))
}

func TestDeleteAvatarLeavesExternalProviderURLAlone(t *testing.T) {
	t.Parallel()

	userID := uuid.MustParse("0195df03-b401-7000-8000-00000000c00b")
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)

	repository.EXPECT().SetUserAvatar(mock.Anything, mock.Anything).Return("https://images.example.test/old.png", nil).Once()

	require.NoError(t, service.DeleteAvatar(t.Context(), DeleteAvatarInput{UserID: userID}))
}

func TestOpenAvatarServesOnlyACurrentPhoto(t *testing.T) {
	t.Parallel()

	avatarID := uuid.MustParse("0195df03-b401-7000-8000-00000000c00c")
	repository := NewAvatarRepositoryMock(t)
	store := NewAvatarStoreMock(t)
	service := NewAvatarService(repository, store)
	repository.EXPECT().IsAvatarCurrent(mock.Anything, domainavatar.LocalURL(avatarID)).Return(true, nil).Once()
	opened := domainavatar.File{ContentType: "image/png", Reader: io.NopCloser(strings.NewReader("png-bytes"))}
	store.EXPECT().Open(mock.Anything, avatarID).Return(opened, nil).Once()

	file, err := service.OpenAvatar(t.Context(), OpenAvatarInput{AvatarID: avatarID})
	require.NoError(t, err)
	defer func() { require.NoError(t, file.Reader.Close()) }()
	require.Equal(t, "image/png", file.ContentType)
	content, err := io.ReadAll(file.Reader)
	require.NoError(t, err)
	require.Equal(t, []byte("png-bytes"), content)
}

func TestOpenAvatarReturnsNotFoundForRetiredOrMissingPhotos(t *testing.T) {
	t.Parallel()

	avatarID := uuid.MustParse("0195df03-b401-7000-8000-00000000c00d")

	t.Run("retired URL", func(t *testing.T) {
		t.Parallel()

		repository := NewAvatarRepositoryMock(t)
		store := NewAvatarStoreMock(t)
		service := NewAvatarService(repository, store)
		repository.EXPECT().IsAvatarCurrent(mock.Anything, domainavatar.LocalURL(avatarID)).Return(false, nil).Once()

		_, err := service.OpenAvatar(t.Context(), OpenAvatarInput{AvatarID: avatarID})
		require.ErrorIs(t, err, domainavatar.ErrNotFound)
	})

	t.Run("current row with missing file", func(t *testing.T) {
		t.Parallel()

		repository := NewAvatarRepositoryMock(t)
		store := NewAvatarStoreMock(t)
		service := NewAvatarService(repository, store)
		repository.EXPECT().IsAvatarCurrent(mock.Anything, domainavatar.LocalURL(avatarID)).Return(true, nil).Once()
		store.EXPECT().Open(mock.Anything, avatarID).Return(domainavatar.File{}, domainavatar.ErrNotFound).Once()

		_, err := service.OpenAvatar(t.Context(), OpenAvatarInput{AvatarID: avatarID})
		require.ErrorIs(t, err, domainavatar.ErrNotFound)
	})
}

func avatarTestPNG(t *testing.T) []byte {
	t.Helper()

	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	draw.Draw(img, img.Bounds(), &image.Uniform{C: color.RGBA{R: 40, G: 180, B: 60, A: 255}}, image.Point{}, draw.Src)
	var out bytes.Buffer
	require.NoError(t, png.Encode(&out, img))

	return out.Bytes()
}
