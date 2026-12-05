package oauth

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	"github.com/pl3lee/chipin/api/internal/gateway/clientdocument"
)

type ClientRepository interface {
	UpsertClient(ctx context.Context, input domainoauth.Client) (domainoauth.Client, error)
	GetClient(ctx context.Context, clientID string) (domainoauth.Client, error)
}

type GrantRepository interface {
	GetGrant(ctx context.Context, grantID uuid.UUID) (domainoauth.Grant, error)
	ListGrantsByUser(ctx context.Context, userID uuid.UUID) ([]domainoauth.Grant, error)
	UpdateGrantScope(ctx context.Context, input domainoauth.Grant) (domainoauth.Grant, error)
	TouchGrantLastUsed(ctx context.Context, input domainoauth.Grant) error
	RevokeGrantForUser(ctx context.Context, input domainoauth.Grant) (domainoauth.Grant, error)
	RevokeGrant(ctx context.Context, grantID uuid.UUID, revokedAt time.Time) error
	RevokeGrantTokens(ctx context.Context, grantID uuid.UUID, revokedAt time.Time) error
}

type TokenRepository interface {
	GetAccessTokenByHash(ctx context.Context, tokenHash string) (domainoauth.AccessToken, error)
	GetRefreshTokenByHash(ctx context.Context, tokenHash string) (domainoauth.RefreshToken, error)
	// RotateRefreshToken rotates the presented token and records the pair the
	// grant issues in one transaction.
	RotateRefreshToken(ctx context.Context, input domainoauth.RotateRefreshTokenInput) error
}

type AuthorizationRequestRepository interface {
	CreateAuthorizationRequest(ctx context.Context, input domainoauth.AuthorizationRequest) (domainoauth.AuthorizationRequest, error)
	GetAuthorizationRequest(ctx context.Context, requestID uuid.UUID) (domainoauth.AuthorizationRequest, error)
	MarkAuthorizationRequestUsed(ctx context.Context, requestID uuid.UUID, usedAt time.Time) (domainoauth.AuthorizationRequest, error)
}

type AuthorizationCodeRepository interface {
	CreateAuthorizationCode(ctx context.Context, input domainoauth.AuthorizationCode) (domainoauth.AuthorizationCode, error)
	GetAuthorizationCodeByHash(ctx context.Context, codeHash string) (domainoauth.AuthorizationCode, error)
	// RedeemAuthorizationCode marks the code used, creates its grant and records
	// the grant's first pair in one transaction.
	RedeemAuthorizationCode(ctx context.Context, input domainoauth.RedeemAuthorizationCodeInput) error
}

type DeviceRepository interface {
	CreateDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error)
	GetDeviceAuthorizationByDeviceCodeHash(ctx context.Context, deviceCodeHash string) (domainoauth.DeviceAuthorization, error)
	GetDeviceAuthorizationByUserCode(ctx context.Context, userCode string) (domainoauth.DeviceAuthorization, error)
	TouchDevicePoll(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error)
	ApproveDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error)
	DenyDeviceAuthorization(ctx context.Context, input domainoauth.DeviceAuthorization) (domainoauth.DeviceAuthorization, error)
	// ConsumeDeviceAuthorization marks the request consumed, creates its grant
	// and records the grant's first pair in one transaction.
	ConsumeDeviceAuthorization(ctx context.Context, input domainoauth.ConsumeDeviceAuthorizationInput) error
}

// DocumentGateway fetches the metadata document a client id names.
type DocumentGateway interface {
	Fetch(ctx context.Context, clientID string) (clientdocument.Fetched, error)
}
