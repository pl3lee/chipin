// Package connectintent keeps the single-use record that binds one browser
// round trip to the person who started it.
package connectintent

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	"github.com/redis/go-redis/v9"
)

type ConnectIntentRepositoryImpl struct {
	redisClient redis.Cmdable
}

type connectIntentRecord struct {
	ID          string `json:"id"`
	UserID      string `json:"userId"`
	Provider    string `json:"provider"`
	AppRedirect string `json:"appRedirect,omitempty"`
	AppState    string `json:"appState,omitempty"`
}

func NewConnectIntentRepository(redisClient redis.Cmdable) *ConnectIntentRepositoryImpl {
	return &ConnectIntentRepositoryImpl{redisClient: redisClient}
}

func (r *ConnectIntentRepositoryImpl) Create(ctx context.Context, input domainidentity.ConnectIntent, ttl time.Duration) error {
	payload, err := json.Marshal(connectIntentRecord{
		ID:          input.ID.String(),
		UserID:      input.UserID.String(),
		Provider:    string(input.Provider),
		AppRedirect: input.AppRedirect,
		AppState:    input.AppState,
	})
	if err != nil {
		return fmt.Errorf("marshal connect intent: %w", err)
	}

	if err := r.redisClient.Set(ctx, redisConnectIntentKey(input.ID), payload, ttl).Err(); err != nil {
		return fmt.Errorf("store connect intent: %w", err)
	}

	return nil
}

// Consume reads the intent and removes it in one step, so a second callback for
// the same state can never connect a second identity.
func (r *ConnectIntentRepositoryImpl) Consume(ctx context.Context, id uuid.UUID) (domainidentity.ConnectIntent, error) {
	payload, err := r.redisClient.GetDel(ctx, redisConnectIntentKey(id)).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return domainidentity.ConnectIntent{}, domainidentity.ErrConnectIntentNotFound
		}

		return domainidentity.ConnectIntent{}, fmt.Errorf("read connect intent: %w", err)
	}

	var record connectIntentRecord
	if err := json.Unmarshal(payload, &record); err != nil {
		return domainidentity.ConnectIntent{}, fmt.Errorf("unmarshal connect intent: %w", err)
	}

	return record.toDomain()
}

func redisConnectIntentKey(id uuid.UUID) string {
	return "sign-in-connect:" + id.String()
}

func (r connectIntentRecord) toDomain() (domainidentity.ConnectIntent, error) {
	id, err := uuid.Parse(r.ID)
	if err != nil {
		return domainidentity.ConnectIntent{}, err
	}

	userID, err := uuid.Parse(r.UserID)
	if err != nil {
		return domainidentity.ConnectIntent{}, err
	}

	return domainidentity.ConnectIntent{
		ID:          id,
		UserID:      userID,
		Provider:    domainidentity.Provider(r.Provider),
		AppRedirect: r.AppRedirect,
		AppState:    r.AppState,
	}, nil
}
