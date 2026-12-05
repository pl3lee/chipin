// Package oauth is the ChipIn authorization server's domain: OAuth clients,
// approvals (grants), the codes that become tokens, and the rules that decide
// whether a redirect URI, a scope or a PKCE verifier is acceptable.
package oauth

import (
	"time"

	"github.com/google/uuid"
)

// ClientKind tells a client the server registered itself from one it learned by
// fetching the metadata document its id names.
type ClientKind string

const (
	ClientKindRegistered       ClientKind = "registered"
	ClientKindMetadataDocument ClientKind = "metadata_document"
)

// The grant types a client may be registered for.
const (
	GrantTypeAuthorizationCode = "authorization_code"
	GrantTypeRefreshToken      = "refresh_token"
	GrantTypeDeviceCode        = "urn:ietf:params:oauth:grant-type:device_code"
)

// DefaultGrantTypes is what a registration that names none gets.
var DefaultGrantTypes = []string{GrantTypeAuthorizationCode, GrantTypeRefreshToken}

// Client is a program that acts for a person.
type Client struct {
	ID              string
	Kind            ClientKind
	Name            string
	URI             *string
	LogoURI         *string
	RedirectURIs    []string
	GrantTypes      []string
	SoftwareID      *string
	SoftwareVersion *string
	IssuedAt        time.Time
	// MetadataExpiresAt is when a metadata-document client is fetched again.
	MetadataExpiresAt *time.Time
}

// AllowsGrantType reports whether the client may use a grant type. A metadata
// document client is always allowed the device grant; a registered one is
// allowed what it registered.
func (c Client) AllowsGrantType(grantType string) bool {
	if c.Kind == ClientKindMetadataDocument {
		return true
	}

	for _, allowed := range c.GrantTypes {
		if allowed == grantType {
			return true
		}
	}

	return false
}

// HasRedirectURIs reports whether the client named anywhere to come back to.
func (c Client) HasRedirectURIs() bool {
	return len(c.RedirectURIs) > 0
}

// Host is the host the consent page shows under the client's name: the host of
// its metadata document, or of its first redirect URI.
func (c Client) Host() string {
	if c.Kind == ClientKindMetadataDocument {
		return hostOf(c.ID)
	}
	if len(c.RedirectURIs) > 0 {
		return hostOf(c.RedirectURIs[0])
	}

	return ""
}

// LastUsedGranularity is how coarsely a connection's last use is recorded: a
// token used many times a minute must not write a row per request.
const LastUsedGranularity = time.Minute

// Grant is one approval: a person let one client act for them with a scope set.
// Every token the approval issued belongs to the grant, so revoking it ends them
// all at once.
type Grant struct {
	ID         uuid.UUID
	UserID     uuid.UUID
	ClientID   string
	Scopes     ScopeSet
	CreatedAt  time.Time
	LastUsedAt *time.Time
	RevokedAt  *time.Time
}

func (g Grant) IsActive() bool {
	return g.RevokedAt == nil
}

// IsUsedSince reports whether the grant was used inside the window, so use is
// recorded at most once per window rather than on every request.
func (g Grant) IsUsedSince(now time.Time, window time.Duration) bool {
	return g.LastUsedAt != nil && now.Sub(*g.LastUsedAt) < window
}

// AccessToken is an issued bearer token. The row keeps the hash only.
type AccessToken struct {
	ID        uuid.UUID
	GrantID   uuid.UUID
	TokenHash string
	CreatedAt time.Time
	ExpiresAt time.Time
	RevokedAt *time.Time
}

func (t AccessToken) IsActive(now time.Time) bool {
	return t.RevokedAt == nil && now.Before(t.ExpiresAt)
}

// RefreshToken is the long-lived half of a token pair. Rotating it marks the old
// row rotated; presenting a rotated one again revokes the whole grant.
type RefreshToken struct {
	ID        uuid.UUID
	GrantID   uuid.UUID
	TokenHash string
	CreatedAt time.Time
	ExpiresAt time.Time
	RotatedAt *time.Time
	RevokedAt *time.Time
}

func (t RefreshToken) IsActive(now time.Time) bool {
	return t.RevokedAt == nil && t.RotatedAt == nil && now.Before(t.ExpiresAt)
}

func (t RefreshToken) WasRotated() bool {
	return t.RotatedAt != nil
}

// AuthorizationRequest is a validated /oauth2/authorize query waiting for the
// person to decide.
type AuthorizationRequest struct {
	ID            uuid.UUID
	ClientID      string
	RedirectURI   string
	CodeChallenge string
	Scopes        ScopeSet
	State         string
	Resource      string
	ExpiresAt     time.Time
	CreatedAt     time.Time
	UsedAt        *time.Time
}

func (r AuthorizationRequest) IsExpired(now time.Time) bool {
	return !now.Before(r.ExpiresAt)
}

func (r AuthorizationRequest) IsUsed() bool {
	return r.UsedAt != nil
}

// IsPending reports whether a consent page may still act on the request.
func (r AuthorizationRequest) IsPending(now time.Time) bool {
	return !r.IsUsed() && !r.IsExpired(now)
}

// AuthorizationCode is the single-use secret an approval hands back. It keeps
// the grant it produced so a second presentation can revoke that grant.
type AuthorizationCode struct {
	ID            uuid.UUID
	RequestID     uuid.UUID
	GrantID       *uuid.UUID
	UserID        uuid.UUID
	ClientID      string
	RedirectURI   string
	CodeChallenge string
	Scopes        ScopeSet
	Resource      string
	CodeHash      string
	ExpiresAt     time.Time
	CreatedAt     time.Time
	UsedAt        *time.Time
}

func (c AuthorizationCode) IsActive(now time.Time) bool {
	return c.UsedAt == nil && now.Before(c.ExpiresAt)
}

// DeviceAuthorization is an RFC 8628 device grant: the browserless client polls
// with the device code while the person types the user code.
type DeviceAuthorization struct {
	ID             uuid.UUID
	ClientID       string
	DeviceCodeHash string
	UserCode       string
	Scopes         ScopeSet
	Resource       string
	// Interval is the minimum time between polls, which grows by SlowDownStep
	// every time the client polls faster.
	Interval     time.Duration
	ExpiresAt    time.Time
	CreatedAt    time.Time
	LastPolledAt *time.Time
	UserID       *uuid.UUID
	ApprovedAt   *time.Time
	DeniedAt     *time.Time
	ConsumedAt   *time.Time
}

func (d DeviceAuthorization) IsExpired(now time.Time) bool {
	return !now.Before(d.ExpiresAt)
}

func (d DeviceAuthorization) IsApproved() bool {
	return d.ApprovedAt != nil && d.DeniedAt == nil
}

func (d DeviceAuthorization) IsDenied() bool {
	return d.DeniedAt != nil
}

// IsPending reports whether a person may still approve or deny the request.
func (d DeviceAuthorization) IsPending(now time.Time) bool {
	return !d.IsExpired(now) && !d.IsApproved() && !d.IsDenied() && d.ConsumedAt == nil
}

// PollAgainAt is the earliest moment the next poll is answered.
func (d DeviceAuthorization) PollAgainAt() time.Time {
	if d.LastPolledAt == nil {
		return d.CreatedAt
	}

	return d.LastPolledAt.Add(d.Interval)
}

// PolledTooSoon reports whether a poll arrived before the interval elapsed.
func (d DeviceAuthorization) PolledTooSoon(now time.Time) bool {
	return d.LastPolledAt != nil && now.Before(d.PollAgainAt())
}

func hostOf(raw string) string {
	parsed, err := parseURL(raw)
	if err != nil {
		return ""
	}

	return parsed.Host
}
