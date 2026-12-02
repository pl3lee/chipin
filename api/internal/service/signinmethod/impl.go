package signinmethod

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
)

type SignInMethodServiceImpl struct {
	identities IdentityRepository
	intents    ConnectIntentRepository
	intentTTL  time.Duration
	now        func() time.Time
}

func NewSignInMethodService(identities IdentityRepository, intents ConnectIntentRepository) *SignInMethodServiceImpl {
	return &SignInMethodServiceImpl{
		identities: identities,
		intents:    intents,
		intentTTL:  ConnectIntentTTL,
		now:        func() time.Time { return time.Now().UTC() },
	}
}

// ListSignInMethods is what Settings shows: every Google and Apple identity the
// person holds. The App Review identity is never a method, and the person it
// signs in cannot manage methods at all.
func (s *SignInMethodServiceImpl) ListSignInMethods(ctx context.Context, input ListSignInMethodsInput) (ListSignInMethodsOutput, error) {
	identities, err := s.identities.ListIdentitiesByUser(ctx, input.UserID)
	if err != nil {
		return ListSignInMethodsOutput{}, fmt.Errorf("list sign-in methods: %w", err)
	}
	if hasReviewIdentity(identities) {
		return ListSignInMethodsOutput{}, domainidentity.ErrSignInMethodsNotAvailable
	}

	methods := make([]domainidentity.SignInMethod, 0, len(identities))
	for _, held := range identities {
		method, ok := held.SignInMethodOf()
		if ok {
			methods = append(methods, method)
		}
	}

	return ListSignInMethodsOutput{Methods: methods}, nil
}

// StartConnect records that this person may add this provider once, then the
// caller sends the browser to the provider with that intent in the state.
func (s *SignInMethodServiceImpl) StartConnect(ctx context.Context, input StartConnectInput) (StartConnectOutput, error) {
	provider, err := connectableProvider(input.Provider)
	if err != nil {
		return StartConnectOutput{}, err
	}

	identities, err := s.identities.ListIdentitiesByUser(ctx, input.UserID)
	if err != nil {
		return StartConnectOutput{}, fmt.Errorf("list sign-in methods: %w", err)
	}
	if hasReviewIdentity(identities) {
		return StartConnectOutput{}, domainidentity.ErrSignInMethodsNotAvailable
	}

	intent := domainidentity.ConnectIntent{
		ID:          newID(),
		UserID:      input.UserID,
		Provider:    provider,
		AppRedirect: input.AppRedirect,
		AppState:    input.AppState,
	}
	if err := s.intents.Create(ctx, intent, s.intentTTL); err != nil {
		return StartConnectOutput{}, fmt.Errorf("start connect: %w", err)
	}

	return StartConnectOutput{Intent: intent}, nil
}

// ConsumeConnect takes the intent a callback names. The intent is the whole
// authorization: the OAuth state carries only its id, and the person in it is
// the one the browser was opened for. The provider must match, so a state from
// one provider's flow cannot finish another's.
func (s *SignInMethodServiceImpl) ConsumeConnect(ctx context.Context, input ConsumeConnectInput) (ConsumeConnectOutput, error) {
	intent, err := s.intents.Consume(ctx, input.IntentID)
	if err != nil {
		return ConsumeConnectOutput{}, err
	}

	provider, providerErr := connectableProvider(input.Provider)
	if providerErr != nil || intent.Provider != provider {
		return ConsumeConnectOutput{}, domainidentity.ErrConnectIntentNotFound
	}

	return ConsumeConnectOutput{Intent: intent}, nil
}

// Connect attaches a verified identity to the signed-in person, which is how
// the app adds Apple from its native sheet.
func (s *SignInMethodServiceImpl) Connect(ctx context.Context, input ConnectInput) (ConnectOutput, error) {
	if _, err := connectableProvider(input.Identity.NormalizedProvider()); err != nil {
		return ConnectOutput{}, err
	}

	method, err := s.connect(ctx, input.UserID, input.Identity)
	if err != nil {
		return ConnectOutput{}, err
	}

	return ConnectOutput{Method: method}, nil
}

// Disconnect removes one provider from the person, refusing the last Google or
// Apple identity: a person with none could not sign in again. Existing sessions
// keep working, because they are not identities.
func (s *SignInMethodServiceImpl) Disconnect(ctx context.Context, input DisconnectInput) (DisconnectOutput, error) {
	provider, err := connectableProvider(input.Provider)
	if err != nil {
		return DisconnectOutput{}, err
	}

	identities, err := s.identities.ListIdentitiesByUser(ctx, input.UserID)
	if err != nil {
		return DisconnectOutput{}, fmt.Errorf("list sign-in methods: %w", err)
	}
	if hasReviewIdentity(identities) {
		return DisconnectOutput{}, domainidentity.ErrSignInMethodsNotAvailable
	}

	detached, err := s.identities.DetachIdentity(ctx, domainidentity.DetachInput{
		UserID:   input.UserID,
		Provider: provider,
		At:       s.now(),
	})
	if err != nil {
		return DisconnectOutput{}, fmt.Errorf("disconnect sign-in method: %w", err)
	}

	method, _ := detached.SignInMethodOf()
	return DisconnectOutput{Method: method}, nil
}

func (s *SignInMethodServiceImpl) connect(ctx context.Context, userID uuid.UUID, verified domainidentity.Identity) (domainidentity.SignInMethod, error) {
	identities, err := s.identities.ListIdentitiesByUser(ctx, userID)
	if err != nil {
		return domainidentity.SignInMethod{}, fmt.Errorf("list sign-in methods: %w", err)
	}
	if hasReviewIdentity(identities) {
		return domainidentity.SignInMethod{}, domainidentity.ErrSignInMethodsNotAvailable
	}

	now := s.now()
	attached, err := s.identities.AttachIdentity(ctx, domainidentity.AttachInput{Identity: domainidentity.Identity{
		ID:                 newID(),
		UserID:             userID,
		Provider:           verified.NormalizedProvider(),
		Subject:            verified.NormalizedSubject(),
		ClientID:           strings.TrimSpace(verified.ClientID),
		Email:              verified.NormalizedEmail(),
		EmailVerified:      verified.EmailVerified,
		EmailAuthoritative: verified.EmailAuthoritative,
		IsPrivateEmail:     verified.IsPrivateEmail,
		RefreshToken:       strings.TrimSpace(verified.RefreshToken),
		CreatedAt:          now,
		UpdatedAt:          now,
	}})
	if err != nil {
		return domainidentity.SignInMethod{}, fmt.Errorf("connect sign-in method: %w", err)
	}

	method, _ := attached.SignInMethodOf()
	return method, nil
}

// connectableProvider names the providers Settings can add and remove. The
// review identity is the server's own way in and never a method.
func connectableProvider(provider domainidentity.Provider) (domainidentity.Provider, error) {
	normalized := domainidentity.Provider(strings.TrimSpace(string(provider)))
	switch normalized {
	case domainidentity.ProviderGoogle, domainidentity.ProviderApple:
		return normalized, nil
	default:
		return "", fmt.Errorf("validate sign-in method: %w", domainidentity.ErrUnknownSignInMethod)
	}
}

func hasReviewIdentity(identities []domainidentity.Identity) bool {
	for _, held := range identities {
		if held.NormalizedProvider() == domainidentity.ProviderReview {
			return true
		}
	}

	return false
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
