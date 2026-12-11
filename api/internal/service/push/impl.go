package push

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
)

// Interval is how often the dispatcher looks for due rows.
const Interval = 5 * time.Second

type PushServiceImpl struct {
	repository PushRepository
	gateway    PushGateway
	now        func() time.Time
}

func NewPushService(repository PushRepository, gateway PushGateway) *PushServiceImpl {
	return &PushServiceImpl{
		repository: repository,
		gateway:    gateway,
		now:        func() time.Time { return time.Now().UTC() },
	}
}

// Run dispatches once at start and then every Interval until the context is
// cancelled.
func (s *PushServiceImpl) Run(ctx context.Context) {
	s.dispatch(ctx)

	ticker := time.NewTicker(Interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			s.dispatch(ctx)
		}
	}
}

func (s *PushServiceImpl) dispatch(ctx context.Context) {
	pushes, err := s.repository.Dispatch(ctx, s.now(), domainpush.Decide)
	if err != nil {
		slog.ErrorContext(ctx, "dispatch push notifications", "error", err)
		return
	}

	messages := make([]domainpush.Message, 0, len(pushes))
	for _, push := range pushes {
		messages = append(messages, push.Decision.Messages(push.Tokens)...)
	}
	if len(messages) == 0 {
		return
	}

	delivery, sendErr := s.gateway.Send(ctx, messages)
	if len(delivery.UnregisteredTokens) > 0 {
		if deleteErr := s.repository.DeleteDevices(ctx, delivery.UnregisteredTokens); deleteErr != nil {
			slog.ErrorContext(ctx, "delete unregistered push devices", "error", deleteErr)
		}
	}
	if sendErr != nil {
		slog.ErrorContext(ctx, "send push notifications", "error", sendErr, "messages", len(messages))
	}
}

func (s *PushServiceImpl) RegisterDevice(ctx context.Context, input RegisterDeviceInput) error {
	now := s.now()
	if err := s.repository.UpsertDevice(ctx, domainpush.Device{
		UserID:    input.UserID,
		Token:     input.Token,
		Platform:  input.Platform,
		CreatedAt: now,
		UpdatedAt: now,
	}); err != nil {
		return fmt.Errorf("register push device: %w", err)
	}

	return nil
}

func (s *PushServiceImpl) DeleteDevice(ctx context.Context, input DeleteDeviceInput) error {
	if err := s.repository.DeleteDevice(ctx, input.UserID, input.Token); err != nil {
		return fmt.Errorf("delete push device: %w", err)
	}

	return nil
}

func (s *PushServiceImpl) Preferences(ctx context.Context, input PreferencesInput) (domainpush.Preferences, error) {
	preferences, err := s.repository.Preferences(ctx, input.UserID)
	if err != nil {
		return domainpush.Preferences{}, fmt.Errorf("get push preferences: %w", err)
	}

	return preferences, nil
}

func (s *PushServiceImpl) UpdatePreferences(ctx context.Context, input UpdatePreferencesInput) (domainpush.Preferences, error) {
	preferences, err := s.repository.UpdatePreferences(ctx, input.UserID, input.Patch, s.now())
	if err != nil {
		return domainpush.Preferences{}, fmt.Errorf("update push preferences: %w", err)
	}

	return preferences, nil
}
