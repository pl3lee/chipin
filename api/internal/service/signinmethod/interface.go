// Package signinmethod lets a signed-in person add a second way to sign in, and
// take one away while another remains. Connecting only ever adds an identity to
// the person who asked: it never claims a placeholder, never creates or merges a
// person, never changes the name or email on the account and issues no session.
package signinmethod

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
)

// ConnectIntentTTL is how long a person has to finish the provider round trip
// a connect started. It matches the OAuth state lifetime.
const ConnectIntentTTL = 10 * time.Minute

// IdentityRepository reads and writes the identities a person signs in with.
type IdentityRepository interface {
	ListIdentitiesByUser(ctx context.Context, userID uuid.UUID) ([]domainidentity.Identity, error)
	AttachIdentity(ctx context.Context, input domainidentity.AttachInput) (domainidentity.Identity, error)
	DetachIdentity(ctx context.Context, input domainidentity.DetachInput) (domainidentity.Identity, error)
}

// ConnectIntentRepository keeps the single-use connect intents. It lives
// outside PostgreSQL so an intent cannot outlive its TTL.
type ConnectIntentRepository interface {
	Create(ctx context.Context, input domainidentity.ConnectIntent, ttl time.Duration) error
	Consume(ctx context.Context, id uuid.UUID) (domainidentity.ConnectIntent, error)
}

type ListSignInMethodsInput struct {
	UserID uuid.UUID
}

type ListSignInMethodsOutput struct {
	Methods []domainidentity.SignInMethod
}

// StartConnectInput begins one connect flow for the person who asked for it.
// AppRedirect and AppState are the app handoff; the web app leaves both empty.
type StartConnectInput struct {
	UserID      uuid.UUID
	Provider    domainidentity.Provider
	AppRedirect string
	AppState    string
}

type StartConnectOutput struct {
	Intent domainidentity.ConnectIntent
}

// ConsumeConnectInput is the intent a browser callback names, and the provider
// the callback came from.
type ConsumeConnectInput struct {
	IntentID uuid.UUID
	Provider domainidentity.Provider
}

type ConsumeConnectOutput struct {
	Intent domainidentity.ConnectIntent
}

// ConnectInput attaches a verified identity to the signed-in person, which is
// how the app connects Apple from its native sheet.
type ConnectInput struct {
	UserID   uuid.UUID
	Identity domainidentity.Identity
}

type ConnectOutput struct {
	Method domainidentity.SignInMethod
}

type DisconnectInput struct {
	UserID   uuid.UUID
	Provider domainidentity.Provider
}

type DisconnectOutput struct {
	Method domainidentity.SignInMethod
}
