// Package signinmethod is Settings' list of ways in, and the connect and
// disconnect that change it. Connecting adds an identity and nothing else: no
// placeholder claim, no person created or merged, no name or email change, no
// session.
package signinmethod

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
)

// ConnectIntentTTL is the window in which a started connect may come back from
// the provider. It matches the OAuth state lifetime.
const ConnectIntentTTL = 10 * time.Minute

// ConnectGrantTTL is the window in which a finished connect may be redeemed
// from Settings.
const ConnectGrantTTL = 5 * time.Minute

type IdentityRepository interface {
	ListIdentitiesByUser(ctx context.Context, userID uuid.UUID) ([]domainidentity.Identity, error)
	AttachIdentity(ctx context.Context, input domainidentity.AttachInput) (domainidentity.Identity, error)
	DetachIdentity(ctx context.Context, input domainidentity.DetachInput) (domainidentity.Identity, error)
}

type EmailSignInCodes interface {
	Send(ctx context.Context, rawEmail string) (address string, err error)
	// Check returns the normalized address the code was issued for.
	Check(ctx context.Context, rawEmail, code string) (address string, err error)
}

// ConnectIntentRepository lives outside PostgreSQL so an intent cannot outlive
// its TTL.
type ConnectIntentRepository interface {
	Create(ctx context.Context, input domainidentity.ConnectIntent, ttl time.Duration) error
	Consume(ctx context.Context, id uuid.UUID) (domainidentity.ConnectIntent, error)
}

// ConnectGrantRepository holds one code per finished connect. Consume deletes
// the grant, so a code adds an identity at most once.
type ConnectGrantRepository interface {
	Create(ctx context.Context, grant domainidentity.ConnectGrant, ttl time.Duration) error
	Consume(ctx context.Context, code string) (domainidentity.ConnectGrant, error)
}

type ListSignInMethodsInput struct {
	UserID uuid.UUID
}

type ListSignInMethodsOutput struct {
	Methods []domainidentity.SignInMethod
}

type StartConnectInput struct {
	UserID      uuid.UUID
	Provider    domainidentity.Provider
	AppRedirect string
	AppState    string
}

type StartConnectOutput struct {
	Intent domainidentity.ConnectIntent
}

type ConsumeConnectInput struct {
	IntentID uuid.UUID
	Provider domainidentity.Provider
}

type ConsumeConnectOutput struct {
	Intent domainidentity.ConnectIntent
}

type ConnectInput struct {
	UserID   uuid.UUID
	Identity domainidentity.Identity
}

type ConnectOutput struct {
	Method domainidentity.SignInMethod
}

type EmailConnectInput struct {
	UserID uuid.UUID
	Email  string
	Code   string
}

type HoldConnectInput struct {
	Intent   domainidentity.ConnectIntent
	Identity domainidentity.Identity
}

type HoldConnectOutput struct {
	Code string
}

type FinishConnectInput struct {
	Code   string
	UserID uuid.UUID
}

type FinishConnectOutput struct {
	Method domainidentity.SignInMethod
}

type DisconnectInput struct {
	UserID   uuid.UUID
	Provider domainidentity.Provider
}

type DisconnectOutput struct {
	Method domainidentity.SignInMethod
}
