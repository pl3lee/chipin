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
	// ProviderReview is the App Review fixed-code sign-in.
	ProviderReview Provider = "review"
	ProviderEmail  Provider = "email"
)

// ReviewSubject is the fixed subject of the one App Review identity.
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
		(provider == ProviderGoogle || provider == ProviderApple || provider == ProviderReview || provider == ProviderEmail)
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
		// A review identity never claims a person by address.
		return ""
	case ProviderEmail:
		if !i.EmailAuthoritative {
			return ""
		}
	}

	return email
}

// LockKey names the advisory lock two authorizations for one subject serialize
// on. The provider is part of it so a Google subject and an Apple subject can
// never block each other.
func (i Identity) LockKey() string {
	return string(i.NormalizedProvider()) + ":" + i.NormalizedSubject()
}

// SignInMethod is one way a signed-in person can sign in. The App Review
// identity is a sign-in but never a method.
type SignInMethod struct {
	Provider       Provider
	Email          string
	IsPrivateEmail bool
}

// SignInMethodOf answers false for a provider Settings does not offer.
func (i Identity) SignInMethodOf() (SignInMethod, bool) {
	switch i.NormalizedProvider() {
	case ProviderGoogle, ProviderApple, ProviderEmail:
		return SignInMethod{
			Provider:       i.NormalizedProvider(),
			Email:          i.NormalizedEmail(),
			IsPrivateEmail: i.IsPrivateEmail,
		}, true
	default:
		return SignInMethod{}, false
	}
}

// ConnectIntent is one browser round trip that adds a provider identity to the
// person who started it.
type ConnectIntent struct {
	ID       uuid.UUID
	UserID   uuid.UUID
	Provider Provider
	// AppRedirect and AppState return the result to the app that started the
	// flow; both are empty for the web app, which reads the result on Settings.
	AppRedirect string
	AppState    string
}

// ConnectGrant is the identity a finished provider round trip proved, held for
// the person who started it until that person redeems Code.
type ConnectGrant struct {
	Code     string
	UserID   uuid.UUID
	Identity Identity
}

type AttachInput struct {
	Identity Identity
}

type DetachInput struct {
	UserID   uuid.UUID
	Provider Provider
	At       time.Time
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
	// NewPerson reports that this sign-in created the person row. Claiming a
	// placeholder or linking an existing person is not a new account.
	NewPerson bool
}

// IsPrivateRelayEmail reports whether Apple's address is a Hide My Email relay
// address. Such an address belongs to one Apple ID and must never identify a
// person another provider knows.
func IsPrivateRelayEmail(email string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(email)), "@privaterelay.appleid.com")
}
