// Package connectgrant stores the one-time code a finished connect leaves for
// the person who started it.
package connectgrant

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

type ConnectGrantRepositoryImpl struct {
	redisClient redis.Cmdable
}

type connectGrantRecord struct {
	UserID   string         `json:"userId"`
	Identity identityRecord `json:"identity"`
}

type identityRecord struct {
	Provider           string `json:"provider"`
	Subject            string `json:"subject"`
	ClientID           string `json:"clientId,omitempty"`
	Email              string `json:"email,omitempty"`
	EmailVerified      bool   `json:"emailVerified,omitempty"`
	EmailAuthoritative bool   `json:"emailAuthoritative,omitempty"`
	IsPrivateEmail     bool   `json:"isPrivateEmail,omitempty"`
	RefreshToken       string `json:"refreshToken,omitempty"`
}

func NewConnectGrantRepository(redisClient redis.Cmdable) *ConnectGrantRepositoryImpl {
	return &ConnectGrantRepositoryImpl{redisClient: redisClient}
}

func (r *ConnectGrantRepositoryImpl) Create(ctx context.Context, grant domainidentity.ConnectGrant, ttl time.Duration) error {
	payload, err := json.Marshal(connectGrantRecord{
		UserID: grant.UserID.String(),
		Identity: identityRecord{
			Provider:           string(grant.Identity.Provider),
			Subject:            grant.Identity.Subject,
			ClientID:           grant.Identity.ClientID,
			Email:              grant.Identity.Email,
			EmailVerified:      grant.Identity.EmailVerified,
			EmailAuthoritative: grant.Identity.EmailAuthoritative,
			IsPrivateEmail:     grant.Identity.IsPrivateEmail,
			RefreshToken:       grant.Identity.RefreshToken,
		},
	})
	if err != nil {
		return fmt.Errorf("marshal connect grant: %w", err)
	}

	if err := r.redisClient.Set(ctx, redisConnectGrantKey(grant.Code), payload, ttl).Err(); err != nil {
		return fmt.Errorf("store connect grant: %w", err)
	}

	return nil
}

// Consume deletes the grant in the same step that reads it.
func (r *ConnectGrantRepositoryImpl) Consume(ctx context.Context, code string) (domainidentity.ConnectGrant, error) {
	payload, err := r.redisClient.GetDel(ctx, redisConnectGrantKey(code)).Bytes()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return domainidentity.ConnectGrant{}, domainidentity.ErrConnectGrantNotFound
		}

		return domainidentity.ConnectGrant{}, fmt.Errorf("read connect grant: %w", err)
	}

	var record connectGrantRecord
	if err := json.Unmarshal(payload, &record); err != nil {
		return domainidentity.ConnectGrant{}, fmt.Errorf("unmarshal connect grant: %w", err)
	}

	userID, err := uuid.Parse(record.UserID)
	if err != nil {
		return domainidentity.ConnectGrant{}, fmt.Errorf("parse connect grant person: %w", err)
	}

	return domainidentity.ConnectGrant{
		Code:   code,
		UserID: userID,
		Identity: domainidentity.Identity{
			Provider:           domainidentity.Provider(record.Identity.Provider),
			Subject:            record.Identity.Subject,
			ClientID:           record.Identity.ClientID,
			Email:              record.Identity.Email,
			EmailVerified:      record.Identity.EmailVerified,
			EmailAuthoritative: record.Identity.EmailAuthoritative,
			IsPrivateEmail:     record.Identity.IsPrivateEmail,
			RefreshToken:       record.Identity.RefreshToken,
		},
	}, nil
}

func redisConnectGrantKey(code string) string {
	return "sign-in-connect-code:" + code
}
