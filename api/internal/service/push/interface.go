package push

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
)

type PushRepository interface {
	UpsertDevice(ctx context.Context, device domainpush.Device) error
	DeleteDevice(ctx context.Context, userID uuid.UUID, token domainpush.Token) error
	DeleteDevices(ctx context.Context, tokens []domainpush.Token) error
	Preferences(ctx context.Context, userID uuid.UUID) (domainpush.Preferences, error)
	UpdatePreferences(ctx context.Context, userID uuid.UUID, patch domainpush.PreferencesPatch, now time.Time) (domainpush.Preferences, error)
	Dispatch(ctx context.Context, now time.Time, decide domainpush.Decider) ([]domainpush.Push, error)
}

type PushGateway interface {
	Send(ctx context.Context, messages []domainpush.Message) (domainpush.Delivery, error)
}

type RegisterDeviceInput struct {
	UserID   uuid.UUID
	Token    domainpush.Token
	Platform domainpush.Platform
}

type DeleteDeviceInput struct {
	UserID uuid.UUID
	Token  domainpush.Token
}

type PreferencesInput struct {
	UserID uuid.UUID
}

type UpdatePreferencesInput struct {
	UserID uuid.UUID
	Patch  domainpush.PreferencesPatch
}
