package avatar

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/gateway/avatarstore"
)

type AvatarServiceImpl struct {
	repository AvatarRepository
	store      AvatarStore
	now        func() time.Time
	newID      func() (uuid.UUID, error)
}

func NewAvatarService(repository AvatarRepository, store AvatarStore) *AvatarServiceImpl {
	return &AvatarServiceImpl{
		repository: repository,
		store:      store,
		now:        func() time.Time { return time.Now().UTC() },
		newID:      func() (uuid.UUID, error) { return uuid.NewV7() },
	}
}

func (s *AvatarServiceImpl) SetAvatar(ctx context.Context, input SetAvatarInput) error {
	image, err := domainavatar.Normalize(input.Data)
	if err != nil {
		return fmt.Errorf("normalize avatar: %w", err)
	}
	id, err := s.newID()
	if err != nil {
		return fmt.Errorf("create avatar id: %w", err)
	}
	if err := s.store.Save(ctx, id, image); err != nil {
		return fmt.Errorf("save avatar: %w", err)
	}
	previousURL, err := s.repository.SetUserAvatar(ctx, domainuser.AvatarUpdate{
		UserID:    input.UserID,
		AvatarURL: domainavatar.LocalURL(id),
		UpdatedAt: s.now(),
	})
	if err != nil {
		if deleteErr := s.store.Delete(ctx, id); deleteErr != nil {
			slog.WarnContext(ctx, "delete saved avatar after failed update", "avatar_id", id.String(), "error", deleteErr.Error())
		}
		return fmt.Errorf("set user avatar: %w", err)
	}
	s.deleteReplacedAvatar(ctx, previousURL)

	return nil
}

func (s *AvatarServiceImpl) DeleteAvatar(ctx context.Context, input DeleteAvatarInput) error {
	previousURL, err := s.repository.SetUserAvatar(ctx, domainuser.AvatarUpdate{
		UserID:    input.UserID,
		AvatarURL: "",
		UpdatedAt: s.now(),
	})
	if err != nil {
		return fmt.Errorf("clear user avatar: %w", err)
	}
	s.deleteReplacedAvatar(ctx, previousURL)

	return nil
}

func (s *AvatarServiceImpl) OpenAvatar(ctx context.Context, input OpenAvatarInput) (domainavatar.File, error) {
	current, err := s.repository.IsAvatarCurrent(ctx, domainavatar.LocalURL(input.AvatarID))
	if err != nil {
		return domainavatar.File{}, fmt.Errorf("check current avatar: %w", err)
	}
	if !current {
		return domainavatar.File{}, domainavatar.ErrNotFound
	}
	file, err := s.store.Open(ctx, input.AvatarID)
	if err != nil {
		if errors.Is(err, avatarstore.ErrNotFound) {
			return domainavatar.File{}, domainavatar.ErrNotFound
		}
		return domainavatar.File{}, fmt.Errorf("open avatar: %w", err)
	}

	return file, nil
}

func (s *AvatarServiceImpl) deleteReplacedAvatar(ctx context.Context, previousURL string) {
	id, ok := domainavatar.ParseLocalURL(previousURL)
	if !ok {
		return
	}
	if err := s.store.Delete(ctx, id); err != nil {
		slog.WarnContext(ctx, "delete replaced avatar failed", "avatar_url", previousURL, "error", err.Error())
	}
}
