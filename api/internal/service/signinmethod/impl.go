package signinmethod

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	signincode "github.com/pl3lee/chipin/api/internal/service/signincode"
)

type SignInMethodServiceImpl struct {
	grants     ConnectGrantRepository
	grantTTL   time.Duration
	identities IdentityRepository
	intents    ConnectIntentRepository
	intentTTL  time.Duration
	now        func() time.Time
	emailCodes EmailSignInCodes
}

func (s *SignInMethodServiceImpl) StartEmailConnect(ctx context.Context, input EmailConnectInput) error {
	methods, err := s.methodsOf(ctx, input.UserID)
	if err != nil {
		return err
	}
	for _, method := range methods {
		if method.Provider == domainidentity.ProviderEmail {
			return domainidentity.ErrAlreadyConnected
		}
	}
	if s.emailCodes == nil {
		return fmt.Errorf("email connect is not configured")
	}
	_, err = s.emailCodes.Send(ctx, input.Email)
	if errors.Is(err, signincode.ErrTooManyAttempts) {
		return ErrEmailConnectRateLimited
	}
	if errors.Is(err, signincode.ErrUnavailable) {
		return fmt.Errorf("send email connect: %w", errors.Join(ErrEmailConnectUnavailable, err))
	}
	return err
}

func (s *SignInMethodServiceImpl) VerifyEmailConnect(ctx context.Context, input EmailConnectInput) (ConnectOutput, error) {
	if s.emailCodes == nil {
		return ConnectOutput{}, fmt.Errorf("email connect is not configured")
	}
	address, err := s.emailCodes.Check(ctx, input.Email, input.Code)
	if errors.Is(err, signincode.ErrExpired) {
		return ConnectOutput{}, ErrEmailConnectExpired
	}
	if errors.Is(err, signincode.ErrInvalidCode) {
		return ConnectOutput{}, ErrEmailConnectInvalidCode
	}
	if err != nil {
		return ConnectOutput{}, err
	}
	return s.Connect(ctx, ConnectInput{UserID: input.UserID, Identity: domainidentity.Identity{Provider: domainidentity.ProviderEmail, Subject: address, Email: address, EmailVerified: true, EmailAuthoritative: true}})
}

func NewSignInMethodService(identities IdentityRepository, intents ConnectIntentRepository, grants ConnectGrantRepository, emailCodes EmailSignInCodes) *SignInMethodServiceImpl {
	service := &SignInMethodServiceImpl{
		grants:     grants,
		grantTTL:   ConnectGrantTTL,
		identities: identities,
		intents:    intents,
		intentTTL:  ConnectIntentTTL,
		now:        func() time.Time { return time.Now().UTC() },
	}
	service.emailCodes = emailCodes
	return service
}

func (s *SignInMethodServiceImpl) ListSignInMethods(ctx context.Context, input ListSignInMethodsInput) (ListSignInMethodsOutput, error) {
	methods, err := s.methodsOf(ctx, input.UserID)
	if err != nil {
		return ListSignInMethodsOutput{}, err
	}

	return ListSignInMethodsOutput{Methods: methods}, nil
}

func (s *SignInMethodServiceImpl) StartConnect(ctx context.Context, input StartConnectInput) (StartConnectOutput, error) {
	provider, err := connectableProvider(input.Provider)
	if err != nil {
		return StartConnectOutput{}, err
	}

	if _, err := s.methodsOf(ctx, input.UserID); err != nil {
		return StartConnectOutput{}, err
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

func (s *SignInMethodServiceImpl) HoldConnect(ctx context.Context, input HoldConnectInput) (HoldConnectOutput, error) {
	code, err := newConnectCode()
	if err != nil {
		return HoldConnectOutput{}, err
	}

	if err := s.grants.Create(ctx, domainidentity.ConnectGrant{
		Code:     code,
		UserID:   input.Intent.UserID,
		Identity: input.Identity,
	}, s.grantTTL); err != nil {
		return HoldConnectOutput{}, fmt.Errorf("hold connect: %w", err)
	}

	return HoldConnectOutput{Code: code}, nil
}

// FinishConnect spends the code whether or not it adds the identity, so a
// refused redeem cannot be retried.
func (s *SignInMethodServiceImpl) FinishConnect(ctx context.Context, input FinishConnectInput) (FinishConnectOutput, error) {
	if _, err := s.methodsOf(ctx, input.UserID); err != nil {
		return FinishConnectOutput{}, err
	}

	grant, err := s.grants.Consume(ctx, strings.TrimSpace(input.Code))
	if err != nil {
		return FinishConnectOutput{}, err
	}
	if grant.UserID != input.UserID {
		return FinishConnectOutput{}, domainidentity.ErrConnectNotYours
	}

	method, err := s.connect(ctx, grant.UserID, grant.Identity)
	if err != nil {
		return FinishConnectOutput{}, err
	}

	return FinishConnectOutput{Method: method}, nil
}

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

func (s *SignInMethodServiceImpl) Disconnect(ctx context.Context, input DisconnectInput) (DisconnectOutput, error) {
	provider, err := connectableProvider(input.Provider)
	if err != nil {
		return DisconnectOutput{}, err
	}

	if _, err := s.methodsOf(ctx, input.UserID); err != nil {
		return DisconnectOutput{}, err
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
	if _, err := s.methodsOf(ctx, userID); err != nil {
		return domainidentity.SignInMethod{}, err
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

func (s *SignInMethodServiceImpl) methodsOf(ctx context.Context, userID uuid.UUID) ([]domainidentity.SignInMethod, error) {
	identities, err := s.identities.ListIdentitiesByUser(ctx, userID)
	if err != nil {
		return nil, fmt.Errorf("list sign-in methods: %w", err)
	}
	if hasReviewIdentity(identities) {
		return nil, domainidentity.ErrSignInMethodsNotAvailable
	}

	methods := make([]domainidentity.SignInMethod, 0, len(identities))
	for _, held := range identities {
		method, ok := held.SignInMethodOf()
		if ok {
			methods = append(methods, method)
		}
	}

	return methods, nil
}

func connectableProvider(provider domainidentity.Provider) (domainidentity.Provider, error) {
	normalized := domainidentity.Provider(strings.TrimSpace(string(provider)))
	switch normalized {
	case domainidentity.ProviderGoogle, domainidentity.ProviderApple, domainidentity.ProviderEmail:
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

func newConnectCode() (string, error) {
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return "", fmt.Errorf("generate connect code: %w", err)
	}

	return hex.EncodeToString(raw), nil
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
