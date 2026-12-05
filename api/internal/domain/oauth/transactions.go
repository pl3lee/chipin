package oauth

import (
	"time"

	"github.com/google/uuid"
)

// TokenIssue is the pair a grant issues, as the store keeps it: the hashes, not
// the secrets the client receives.
type TokenIssue struct {
	Access  AccessToken
	Refresh RefreshToken
}

// RotateRefreshTokenInput rotates one refresh token and records the pair the
// grant issues, as one unit of work: a failed insert must leave the presented
// token usable rather than strand the client.
type RotateRefreshTokenInput struct {
	Current RefreshToken
	Issue   TokenIssue
	// Scopes narrows the grant in the same write; nil leaves it as it is.
	Scopes *ScopeSet
}

// DecideAuthorizationRequestInput consumes one consent request and, on
// approval, stores the code it hands back, as one unit of work: a failed insert
// must leave the request pending so the person can decide again.
type DecideAuthorizationRequestInput struct {
	RequestID uuid.UUID
	UsedAt    time.Time
	Code      *AuthorizationCode
}

// RedeemAuthorizationCodeInput marks a code used, creates the grant it approved
// and records that grant's first pair, as one unit of work.
type RedeemAuthorizationCodeInput struct {
	CodeID uuid.UUID
	UsedAt time.Time
	Grant  Grant
	Issue  TokenIssue
}

// ConsumeDeviceAuthorizationInput marks a device request consumed, creates the
// grant the person approved and records its first pair, as one unit of work.
type ConsumeDeviceAuthorizationInput struct {
	DeviceID   uuid.UUID
	ConsumedAt time.Time
	Grant      Grant
	Issue      TokenIssue
}
