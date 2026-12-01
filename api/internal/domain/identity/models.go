// Package identity names the ways a person signs in. An identity is one
// provider subject: Google's numeric subject or Apple's stable subject. A person
// may hold both, and a person is a member exactly when they hold at least one.
package identity

import (
	"strings"
	"time"

	"github.com/google/uuid"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

// Provider is a sign-in provider this server speaks.
type Provider string

const (
	ProviderGoogle Provider = "google"
	ProviderApple  Provider = "apple"
	// ProviderReview is the one App Review password sign-in. Its identity is
	// made and removed by the admin command only, never by a sign-in that links
	// or claims a person by address.
	ProviderReview Provider = "review"
)

// ReviewSubject is the fixed subject of the one App Review identity. The admin
// command makes it and the password sign-in looks it up; nothing else does.
const ReviewSubject = "app-review"

// Identity is one way a person signs in: the provider's own subject for the
// account, the address that provider last proved, and whatever refresh token the
// server keeps so it can revoke the provider's access later.
type Identity struct {
	ID       uuid.UUID
	UserID   uuid.UUID
	Provider Provider
	Subject  string
	// ClientID is the Apple client (Services ID or bundle ID) the refresh token
	// belongs to; Google identities keep it empty.
	ClientID string
	Email    string
	// EmailVerified records the provider's own verification claim.
	EmailVerified bool
	// EmailAuthoritative says this sign-in was strong enough to link to a person
	// who already holds the address: Google only for a @gmail.com address or one
	// in a hosted domain, Apple only for a verified, non-relay address.
	EmailAuthoritative bool
	IsPrivateEmail     bool
	RefreshToken       string
	CreatedAt          time.Time
	UpdatedAt          time.Time
}

func (i Identity) NormalizedProvider() Provider {
	return Provider(strings.TrimSpace(string(i.Provider)))
}

func (i Identity) NormalizedSubject() string {
	return strings.TrimSpace(i.Subject)
}

func (i Identity) NormalizedEmail() string {
	return strings.TrimSpace(strings.ToLower(i.Email))
}

// IsValid reports whether this is an identity this server can store: a known
// provider and a subject.
func (i Identity) IsValid() bool {
	provider := i.NormalizedProvider()

	return i.NormalizedSubject() != "" &&
		(provider == ProviderGoogle || provider == ProviderApple || provider == ProviderReview)
}

// ClaimableEmail is the address this identity may claim a placeholder by:
// Google keeps its present rule (any verified address), Apple needs an address
// it verified and the person did not hide.
func (i Identity) ClaimableEmail() string {
	email := i.NormalizedEmail()
	if email == "" || !i.EmailVerified {
		return ""
	}
	switch i.NormalizedProvider() {
	case ProviderApple:
		if !i.EmailAuthoritative {
			return ""
		}
	case ProviderReview:
		// The review identity is a fixed subject made by the admin command; a
		// password sign-in never claims or links a person by address.
		return ""
	}

	return email
}

// LockKey names the advisory lock two authorizations for one subject serialize
// on. The provider is part of it so a Google subject and an Apple subject can
// never block each other.
func (i Identity) LockKey() string {
	return string(i.NormalizedProvider()) + ":" + i.NormalizedSubject()
}

// ResolveInput is a verified sign-in to turn into the person who owns it.
type ResolveInput struct {
	Identity Identity
	// NewUser names the person to create when nothing links this identity: its
	// id, name, avatar and default currency. Email is decided from the identity.
	NewUser domainuser.User
}

// Resolved is the person an identity signs in, with the identity as stored.
type Resolved struct {
	User     domainuser.User
	Identity Identity
}

// IsPrivateRelayEmail reports whether Apple's address is a Hide My Email relay
// address. Such an address belongs to one Apple ID and must never identify a
// person another provider knows.
func IsPrivateRelayEmail(email string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(email)), "@privaterelay.appleid.com")
}
