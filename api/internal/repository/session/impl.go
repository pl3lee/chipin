package session

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	"github.com/redis/go-redis/v9"
)

type SessionRepositoryImpl struct {
	redisClient redis.Cmdable
}

type sessionRecord struct {
	ID        string     `json:"id"`
	UserID    string     `json:"userId"`
	TokenHash string     `json:"tokenHash"`
	ExpiresAt time.Time  `json:"expiresAt"`
	CreatedAt time.Time  `json:"createdAt"`
	RevokedAt *time.Time `json:"revokedAt"`
}

func NewSessionRepository(redisClient redis.Cmdable) *SessionRepositoryImpl {
	return &SessionRepositoryImpl{redisClient: redisClient}
}

func (r *SessionRepositoryImpl) CreateSession(ctx context.Context, input domainsession.Session) (domainsession.Session, error) {
	record := sessionRecord{
		ID:        input.ID.String(),
		UserID:    input.UserID.String(),
		TokenHash: input.TokenHash,
		ExpiresAt: input.ExpiresAt,
		CreatedAt: input.CreatedAt,
		RevokedAt: input.RevokedAt,
	}

	payload, err := json.Marshal(record)
	if err != nil {
		return domainsession.Session{}, fmt.Errorf("marshal session: %w", err)
	}

	ttl := time.Until(input.ExpiresAt)
	if err := r.redisClient.Set(ctx, redisSessionKey(input.TokenHash), payload, ttl).Err(); err != nil {
		return domainsession.Session{}, fmt.Errorf("create session: %w", err)
	}

	indexKey := redisUserSessionsKey(input.UserID)
	if err := r.redisClient.SAdd(ctx, indexKey, redisSessionKey(input.TokenHash)).Err(); err != nil {
		return domainsession.Session{}, fmt.Errorf("index session for user: %w", err)
	}
	if err := r.redisClient.Expire(ctx, indexKey, ttl).Err(); err != nil {
		return domainsession.Session{}, fmt.Errorf("expire session index for user: %w", err)
	}

	return input, nil
}

// RevokeSessionsForUser drops every session the person holds, which is what
// deleting an account needs: one live token is enough to keep using it.
func (r *SessionRepositoryImpl) RevokeSessionsForUser(ctx context.Context, userID uuid.UUID) error {
	indexKey := redisUserSessionsKey(userID)

	keys, err := r.redisClient.SMembers(ctx, indexKey).Result()
	if err != nil {
		return fmt.Errorf("list sessions for user: %w", err)
	}

	if len(keys) > 0 {
		if err := r.redisClient.Del(ctx, keys...).Err(); err != nil {
			return fmt.Errorf("revoke sessions for user: %w", err)
		}
	}
	if err := r.redisClient.Del(ctx, indexKey).Err(); err != nil {
		return fmt.Errorf("delete session index for user: %w", err)
	}

	return nil
}

func (r *SessionRepositoryImpl) GetSessionByTokenHash(ctx context.Context, input domainsession.Session) (domainsession.Session, error) {
	payload, err := r.redisClient.Get(ctx, redisSessionKey(input.TokenHash)).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return domainsession.Session{}, fmt.Errorf("get session by token hash: %w", domainsession.ErrSessionNotFound)
		}

		return domainsession.Session{}, fmt.Errorf("get session by token hash: %w", err)
	}

	var record sessionRecord
	if err := json.Unmarshal(payload, &record); err != nil {
		return domainsession.Session{}, fmt.Errorf("unmarshal session: %w", err)
	}

	sessionValue, parseErr := record.toDomain()
	if parseErr != nil {
		return domainsession.Session{}, fmt.Errorf("parse session: %w", parseErr)
	}

	return sessionValue, nil
}

func (r *SessionRepositoryImpl) RevokeSession(ctx context.Context, input domainsession.Session) (domainsession.Session, error) {
	revokedAt := time.Now().UTC()
	input.RevokedAt = &revokedAt

	record := sessionRecord{
		ID:        input.ID.String(),
		UserID:    input.UserID.String(),
		TokenHash: input.TokenHash,
		ExpiresAt: input.ExpiresAt,
		CreatedAt: input.CreatedAt,
		RevokedAt: input.RevokedAt,
	}

	payload, err := json.Marshal(record)
	if err != nil {
		return domainsession.Session{}, fmt.Errorf("marshal revoked session: %w", err)
	}

	if err := r.redisClient.Set(ctx, redisSessionKey(input.TokenHash), payload, time.Until(input.ExpiresAt)).Err(); err != nil {
		return domainsession.Session{}, fmt.Errorf("revoke session: %w", err)
	}

	return input, nil
}
