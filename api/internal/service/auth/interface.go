package auth

import (
	"context"
	"time"

	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type UserRepository interface {
	GetUserByID(ctx context.Context, input domainuser.User) (domainuser.User, error)
	GetUserByEmail(ctx context.Context, input domainuser.User) (domainuser.User, error)
	UpdateUser(ctx context.Context, input domainuser.User) (domainuser.User, error)
	CompleteOnboarding(ctx context.Context, input domainuser.User) (domainuser.User, error)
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

// OAuthTokenRepository resolves an agent's access token to the grant it was
// issued from, and records that use.
type OAuthTokenRepository interface {
	GetAccessTokenByHash(ctx context.Context, tokenHash string) (domainoauth.AccessToken, error)
	GetGrant(ctx context.Context, grantID uuid.UUID) (domainoauth.Grant, error)
	TouchGrantLastUsed(ctx context.Context, input domainoauth.Grant) error
}

type SessionRepository interface {
	CreateSession(ctx context.Context, input domainsession.Session) (domainsession.Session, error)
	GetSessionByTokenHash(ctx context.Context, input domainsession.Session) (domainsession.Session, error)
	RevokeSession(ctx context.Context, input domainsession.Session) (domainsession.Session, error)
}

type EmailSignInCodes interface {
	Send(ctx context.Context, rawEmail string) (address string, err error)
	// Check returns the normalized address the code was issued for.
	Check(ctx context.Context, rawEmail, code string) (address string, err error)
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

type LoginWithEmailInput struct {
	Email       string
	Code        string
	InviteToken string
}

type CreateTestSessionInput struct {
	Email string
	Name  string
	// NeedsOnboarding asks for a person who has not finished the flow.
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

// AuthenticateInput is what a request presents: a browser session token or an
// OAuth access token, never both.
type AuthenticateInput struct {
	SessionToken string
	AccessToken  string
}

// AuthenticateOutput is the resolved caller: the person, the session when the
// call came from a browser, and the grant when it came from an agent.
type AuthenticateOutput struct {
	User    domainuser.User
	Session domainsession.Session
	Grant   domainoauth.Grant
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

// CompleteOnboardingInput names the person who finished the flow.
type CompleteOnboardingInput struct {
	UserID uuid.UUID
}

type CompleteOnboardingOutput struct {
	User domainuser.User
}

// ReviewAttemptLimiter reserves failed review sign-in attempts.
type ReviewAttemptLimiter interface {
	Reserve(ctx context.Context, key string, limit int64, window time.Duration) (bool, error)
	Release(ctx context.Context, key string) error
}
