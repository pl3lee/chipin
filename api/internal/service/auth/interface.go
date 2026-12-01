package auth

import (
	"context"

	"github.com/google/uuid"
	domainapikey "github.com/pl3lee/chipin/api/internal/domain/api_key"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type UserRepository interface {
	GetUserByID(ctx context.Context, input domainuser.User) (domainuser.User, error)
	GetUserByEmail(ctx context.Context, input domainuser.User) (domainuser.User, error)
	UpdateUser(ctx context.Context, input domainuser.User) (domainuser.User, error)
	CompleteOnboarding(ctx context.Context, input domainuser.User) (domainuser.User, error)
	ResetOnboarding(ctx context.Context, input domainuser.User) error
}

type InviteRepository interface {
	GetGroupByInviteToken(ctx context.Context, inviteToken string) (domaingroup.Group, error)
}

// SignInIdentityRepository stores every way a person signs in and resolves a
// verified sign-in into the person who owns it. Both providers go through it so
// the linking rule cannot drift between them.
type SignInIdentityRepository interface {
	GetUserByIdentity(ctx context.Context, input domainidentity.Identity) (domainuser.User, error)
	GetUserByAuthoritativeEmail(ctx context.Context, input domainidentity.Identity) (domainuser.User, error)
	ResolveSignIn(ctx context.Context, input domainidentity.ResolveInput) (domainidentity.Resolved, error)
}

// AppleTokenRevoker trades a stored Apple refresh token for the end of this
// server's access to the person's Apple account.
type AppleTokenRevoker interface {
	RevokeRefreshToken(ctx context.Context, clientID string, refreshToken string) error
}

type APIKeyRepository interface {
	CreateAPIKey(ctx context.Context, input domainapikey.APIKey) (domainapikey.APIKey, error)
	ListActiveAPIKeysByUser(ctx context.Context, input domainapikey.APIKey) ([]domainapikey.APIKey, error)
	GetAPIKeyByTokenHash(ctx context.Context, input domainapikey.APIKey) (domainapikey.APIKey, error)
	TouchAPIKeyLastUsed(ctx context.Context, input domainapikey.APIKey) error
	RevokeAPIKey(ctx context.Context, input domainapikey.APIKey) (domainapikey.APIKey, error)
	UpdateAPIKeyName(ctx context.Context, input domainapikey.APIKey) (domainapikey.APIKey, error)
}

type SessionRepository interface {
	CreateSession(ctx context.Context, input domainsession.Session) (domainsession.Session, error)
	GetSessionByTokenHash(ctx context.Context, input domainsession.Session) (domainsession.Session, error)
	RevokeSession(ctx context.Context, input domainsession.Session) (domainsession.Session, error)
}

type LocalBypassUserRepository interface {
	ResolveSignIn(ctx context.Context, input domainidentity.ResolveInput) (domainidentity.Resolved, error)
}

type LocalBypassSession struct {
	User    domainuser.User
	Session domainsession.Session
	Token   string
}

type LoginWithGoogleInput struct {
	GoogleSubject string
	Email         string
	// EmailVerified is Google's own claim that the person owns the address.
	EmailVerified bool
	// EmailAuthoritative says the address is a @gmail.com one or belongs to a
	// hosted domain, which is when Google is strong enough to link by it.
	EmailAuthoritative bool
	Name               string
	AvatarURL          string
	// InviteToken is the group invite the sign-in followed, if any.
	InviteToken string
}

// LoginOutput is what every provider sign-in ends with: the person, their
// session, and the token the client stores.
type LoginOutput struct {
	User         domainuser.User
	Session      domainsession.Session
	SessionToken string
}

type LoginWithGoogleOutput = LoginOutput

type LoginWithAppleOutput = LoginOutput

// LoginWithAppleInput is a verified Sign in with Apple authorization. Apple
// sends the person's name only on the first authorization, and marks the address
// it shares as private when the person hid it.
type LoginWithAppleInput struct {
	AppleSubject   string
	Email          string
	EmailVerified  bool
	IsPrivateEmail bool
	Name           string
	ClientID       string
	RefreshToken   string
	// InviteToken is the group invite the sign-in followed, if any.
	InviteToken string
}

type CreateTestSessionInput struct {
	Email string
	Name  string
	// NeedsOnboarding asks for a person who has not been through the first-run
	// flow: a new person when the address is unknown, and the existing person
	// put back at the start when it is not. Tests use it to drive the flow.
	NeedsOnboarding bool
}

type CreateTestSessionOutput struct {
	User         domainuser.User
	Session      domainsession.Session
	SessionToken string
}

type LogoutInput struct {
	Session domainsession.Session
}

type LogoutOutput struct {
	Session domainsession.Session
}

type AuthenticateInput struct {
	SessionToken string
	APIKey       string
}

type AuthenticateSessionInput struct {
	SessionToken string
}

type AuthenticateOutput struct {
	User    domainuser.User
	Session domainsession.Session
	APIKey  domainapikey.APIKey
}

type CreateAPIKeyInput struct {
	UserID uuid.UUID
	Name   string
}

type CreateAPIKeyOutput struct {
	APIKey    domainapikey.APIKey
	RawAPIKey string
}

type ListAPIKeysInput struct {
	UserID uuid.UUID
}

type ListAPIKeysOutput struct {
	APIKeys []domainapikey.APIKey
}

type RevokeAPIKeyInput struct {
	UserID   uuid.UUID
	APIKeyID uuid.UUID
}

type RevokeAPIKeyOutput struct {
	APIKey domainapikey.APIKey
}

type UpdateAPIKeyNameInput struct {
	UserID   uuid.UUID
	APIKeyID uuid.UUID
	Name     string
}

type UpdateAPIKeyNameOutput struct {
	APIKey domainapikey.APIKey
}

// UpdateMeInput patches the signed-in person. A nil field is left unchanged.
type UpdateMeInput struct {
	UserID          uuid.UUID
	Name            *string
	DefaultCurrency *string
}

type UpdateMeOutput struct {
	User domainuser.User
}

// CompleteOnboardingInput names the person who finished, or skipped, the
// first-run flow.
type CompleteOnboardingInput struct {
	UserID uuid.UUID
}

type CompleteOnboardingOutput struct {
	User domainuser.User
}
