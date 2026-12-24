// Package avatar stores a person's profile photo and serves their current one.
package avatar

import (
	"context"

	"github.com/google/uuid"
	domainavatar "github.com/pl3lee/chipin/api/internal/domain/avatar"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type AvatarRepository interface {
	SetUserAvatar(ctx context.Context, input domainuser.AvatarUpdate) (string, error)
	IsAvatarCurrent(ctx context.Context, avatarURL string) (bool, error)
}

type AvatarStore interface {
	Save(ctx context.Context, id uuid.UUID, image domainavatar.Image) error
	Open(ctx context.Context, id uuid.UUID) (domainavatar.File, error)
	Delete(ctx context.Context, id uuid.UUID) error
}

type SetAvatarInput struct {
	UserID uuid.UUID
	Data   []byte
}

type DeleteAvatarInput struct {
	UserID uuid.UUID
}

type OpenAvatarInput struct {
	AvatarID uuid.UUID
}
