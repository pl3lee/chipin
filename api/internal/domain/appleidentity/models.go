package appleidentity

import (
	"strings"
	"time"

	"github.com/google/uuid"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

// PrivateRelayDomain is the domain Apple's Hide My Email hands out. A relay
// address belongs to one Apple ID alone, so it says nothing about who the person
// is and never links an Apple identity to an existing person.
const PrivateRelayDomain = "privaterelay.appleid.com"

// Identity is one Sign in with Apple authorization: the Apple subject it proves,
// the person it signs in, and the refresh token Apple issued for it.
type Identity struct {
	ID             uuid.UUID
	UserID         uuid.UUID
	Subject        string
	ClientID       string
	Email          string
	IsPrivateEmail bool
	RefreshToken   string
	CreatedAt      time.Time
	UpdatedAt      time.Time
}

func (i Identity) NormalizedSubject() string {
	return strings.TrimSpace(i.Subject)
}

func (i Identity) NormalizedEmail() string {
	return strings.TrimSpace(strings.ToLower(i.Email))
}

// IsPrivateRelayEmail reports whether the address is an Apple relay address.
func IsPrivateRelayEmail(email string) bool {
	return strings.HasSuffix(strings.TrimSpace(strings.ToLower(email)), "@"+PrivateRelayDomain)
}

// ResolveInput is one Apple sign-in seen by the identity store.
type ResolveInput struct {
	// Identity is what Apple proved. An empty RefreshToken keeps the one an
	// earlier sign-in stored.
	Identity Identity
	// LinkByEmail lets a first sign-in take over the person whose email Apple
	// proved and that is not a relay address.
	LinkByEmail bool
	// NewUser carries the id, name, email and default currency of the person to
	// create when nothing links this identity yet.
	NewUser domainuser.User
}

// Resolved is the person an identity signs in, with the identity as stored.
type Resolved struct {
	Identity Identity
	User     domainuser.User
}
