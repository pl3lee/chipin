package auth

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	domainapikey "github.com/pl3lee/chipin/api/internal/domain/api_key"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/token"
)

const maxNameLength = 80

// unknownAppleName is the name a new Apple person gets when Apple shares no
// name and their email has no local part to fall back to.
const unknownAppleName = "ChipIn user"

type AuthServiceImpl struct {
	userRepository    UserRepository
	apiKeyRepository  APIKeyRepository
	sessionRepository SessionRepository
	inviteRepository  InviteRepository
	signInRepository  SignInIdentityRepository
	appleTokenRevoker AppleTokenRevoker
	signupPolicy      domainuser.SignupPolicy
	sessionTTL        time.Duration
	now               func() time.Time
}

func NewAuthService(
	userRepository UserRepository,
	apiKeyRepository APIKeyRepository,
	sessionRepository SessionRepository,
	inviteRepository InviteRepository,
	signInRepository SignInIdentityRepository,
	appleTokenRevoker AppleTokenRevoker,
	signupPolicy domainuser.SignupPolicy,
	sessionTTL time.Duration,
) *AuthServiceImpl {
	return &AuthServiceImpl{
		userRepository:    userRepository,
		apiKeyRepository:  apiKeyRepository,
		sessionRepository: sessionRepository,
		inviteRepository:  inviteRepository,
		signInRepository:  signInRepository,
		appleTokenRevoker: appleTokenRevoker,
		signupPolicy:      signupPolicy,
		sessionTTL:        sessionTTL,
		now:               func() time.Time { return time.Now().UTC() },
	}
}

func (s *AuthServiceImpl) LoginWithGoogle(ctx context.Context, input LoginWithGoogleInput) (LoginWithGoogleOutput, error) {
	googleSubject := strings.TrimSpace(input.GoogleSubject)
	email := strings.TrimSpace(strings.ToLower(input.Email))
	if googleSubject == "" {
		return LoginWithGoogleOutput{}, fmt.Errorf("validate google subject: %w", domainuser.ErrInvalidGoogleSubject)
	}
	// Google only proves the address when it is verified, so a sign-in may
	// arrive without one; the account is then resolved by subject alone.
	if email != "" && !strings.Contains(email, "@") {
		return LoginWithGoogleOutput{}, fmt.Errorf("validate email: %w", domainuser.ErrInvalidEmail)
	}

	verifiedEmail := ""
	if input.EmailVerified {
		verifiedEmail = email
	}
	identity := domainidentity.Identity{
		ID:                 newID(),
		Provider:           domainidentity.ProviderGoogle,
		Subject:            googleSubject,
		Email:              email,
		EmailVerified:      input.EmailVerified,
		EmailAuthoritative: input.EmailAuthoritative && verifiedEmail != "",
	}

	if err := s.authorizeSignup(ctx, verifiedEmail, identity, input.InviteToken); err != nil {
		return LoginWithGoogleOutput{}, fmt.Errorf("authorize signup: %w", err)
	}

	now := s.now()
	resolved, err := s.signInRepository.ResolveSignIn(ctx, domainidentity.ResolveInput{
		Identity: identity,
		NewUser: domainuser.User{
			ID:              newID(),
			Name:            displayName(input.Name, verifiedEmail),
			AvatarURL:       strings.TrimSpace(input.AvatarURL),
			DefaultCurrency: domainuser.DefaultCurrency,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	if err != nil {
		return LoginWithGoogleOutput{}, fmt.Errorf("resolve google account: %w", err)
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, resolved.User.ID)
	if sessionErr != nil {
		return LoginWithGoogleOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}

	return LoginWithGoogleOutput{User: resolved.User, Session: sessionValue, SessionToken: sessionToken}, nil
}

func (s *AuthServiceImpl) CreateTestSession(ctx context.Context, input CreateTestSessionInput) (CreateTestSessionOutput, error) {
	email := strings.TrimSpace(strings.ToLower(input.Email))
	if email == "" || !strings.Contains(email, "@") {
		return CreateTestSessionOutput{}, fmt.Errorf("validate email: %w", domainuser.ErrInvalidEmail)
	}

	name := strings.TrimSpace(input.Name)
	if name == "" {
		name = "E2E Test User"
	}

	googleSubject := fmt.Sprintf("test:%s", email)
	identity := domainidentity.Identity{
		ID:                 newID(),
		Provider:           domainidentity.ProviderGoogle,
		Subject:            googleSubject,
		Email:              email,
		EmailVerified:      true,
		EmailAuthoritative: true,
	}
	if err := s.authorizeSignup(ctx, email, identity, ""); err != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("authorize signup: %w", err)
	}

	now := s.now()
	existing, findErr := s.signInRepository.GetUserByIdentity(ctx, identity)
	if findErr != nil && !errors.Is(findErr, domainuser.ErrUserNotFound) {
		return CreateTestSessionOutput{}, fmt.Errorf("find test account: %w", findErr)
	}

	// A person who signed in through this same test identity keeps their row, so
	// a suite can ask for the flow on an account it already made. Every other
	// case goes through the sign-in below, which claims a placeholder or makes a
	// person exactly as a provider sign-in does.
	if findErr == nil && !existing.IsDeleted() {
		expected, appliedErr := s.applyTestOnboarding(ctx, existing, input.NeedsOnboarding, now)
		if appliedErr != nil {
			return CreateTestSessionOutput{}, appliedErr
		}

		sessionValue, sessionToken, sessionErr := s.createSession(ctx, expected.ID)
		if sessionErr != nil {
			return CreateTestSessionOutput{}, fmt.Errorf("create session: %w", sessionErr)
		}

		return CreateTestSessionOutput{User: expected, Session: sessionValue, SessionToken: sessionToken}, nil
	}

	resolved, err := s.signInRepository.ResolveSignIn(ctx, domainidentity.ResolveInput{
		Identity: identity,
		NewUser: domainuser.User{
			ID:              newID(),
			Name:            name,
			DefaultCurrency: domainuser.DefaultCurrency,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	if err != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("resolve test account: %w", err)
	}

	// Without the flag the person is complete, which is what every other suite
	// expects of the accounts it makes. A claimed placeholder keeps whatever the
	// placeholder had, which is NULL, so the flow shows for a new person.
	if !input.NeedsOnboarding && resolved.User.NeedsOnboarding() {
		completed, completeErr := s.userRepository.CompleteOnboarding(ctx, domainuser.User{ID: resolved.User.ID, UpdatedAt: now})
		if completeErr != nil {
			return CreateTestSessionOutput{}, fmt.Errorf("complete onboarding: %w", completeErr)
		}
		resolved.User = completed
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, resolved.User.ID)
	if sessionErr != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}

	return CreateTestSessionOutput{User: resolved.User, Session: sessionValue, SessionToken: sessionToken}, nil
}

// applyTestOnboarding moves a test account to the state the suite asked for and
// returns the person as it now stands.
func (s *AuthServiceImpl) applyTestOnboarding(ctx context.Context, person domainuser.User, needsOnboarding bool, now time.Time) (domainuser.User, error) {
	if needsOnboarding {
		if person.NeedsOnboarding() {
			return person, nil
		}
		if err := s.userRepository.ResetOnboarding(ctx, person); err != nil {
			return domainuser.User{}, fmt.Errorf("reset onboarding: %w", err)
		}
		person.OnboardedAt = time.Time{}

		return person, nil
	}

	if !person.NeedsOnboarding() {
		return person, nil
	}

	completed, err := s.userRepository.CompleteOnboarding(ctx, domainuser.User{ID: person.ID, UpdatedAt: now})
	if err != nil {
		return domainuser.User{}, fmt.Errorf("complete onboarding: %w", err)
	}

	return completed, nil
}

func (s *AuthServiceImpl) Logout(ctx context.Context, input LogoutInput) (LogoutOutput, error) {
	revokedSession, revokeErr := s.sessionRepository.RevokeSession(ctx, input.Session)
	if revokeErr != nil {
		return LogoutOutput{}, fmt.Errorf("revoke session: %w", revokeErr)
	}

	return LogoutOutput{Session: revokedSession}, nil
}

func (s *AuthServiceImpl) Authenticate(ctx context.Context, input AuthenticateInput) (AuthenticateOutput, error) {
	switch {
	case strings.TrimSpace(input.SessionToken) != "":
		return s.authenticateSessionToken(ctx, input.SessionToken)
	case strings.TrimSpace(input.APIKey) != "":
		return s.authenticateAPIKey(ctx, input.APIKey)
	default:
		return AuthenticateOutput{}, fmt.Errorf("authenticate credentials: %w", domainsession.ErrInvalidSession)
	}
}

func (s *AuthServiceImpl) AuthenticateSession(ctx context.Context, input AuthenticateSessionInput) (AuthenticateOutput, error) {
	return s.authenticateSessionToken(ctx, input.SessionToken)
}

func (s *AuthServiceImpl) CreateAPIKey(ctx context.Context, input CreateAPIKeyInput) (CreateAPIKeyOutput, error) {
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return CreateAPIKeyOutput{}, fmt.Errorf("validate api key name: %w", domainapikey.ErrInvalidAPIKeyName)
	}

	rawAPIKey, tokenHash, err := newAPIKeyToken()
	if err != nil {
		return CreateAPIKeyOutput{}, fmt.Errorf("generate api key: %w", err)
	}

	now := s.now()
	createdAPIKey, createErr := s.apiKeyRepository.CreateAPIKey(ctx, domainapikey.APIKey{
		ID:        newID(),
		UserID:    input.UserID,
		Name:      name,
		TokenHash: tokenHash,
		Prefix:    domainapikey.DisplayPrefix(rawAPIKey),
		CreatedAt: now,
	})
	if createErr != nil {
		return CreateAPIKeyOutput{}, fmt.Errorf("create api key: %w", createErr)
	}

	return CreateAPIKeyOutput{APIKey: createdAPIKey, RawAPIKey: rawAPIKey}, nil
}

func (s *AuthServiceImpl) ListAPIKeys(ctx context.Context, input ListAPIKeysInput) (ListAPIKeysOutput, error) {
	apiKeys, err := s.apiKeyRepository.ListActiveAPIKeysByUser(ctx, domainapikey.APIKey{UserID: input.UserID})
	if err != nil {
		return ListAPIKeysOutput{}, fmt.Errorf("list api keys: %w", err)
	}

	return ListAPIKeysOutput{APIKeys: apiKeys}, nil
}

func (s *AuthServiceImpl) RevokeAPIKey(ctx context.Context, input RevokeAPIKeyInput) (RevokeAPIKeyOutput, error) {
	revokedAt := s.now()
	apiKeyValue, err := s.apiKeyRepository.RevokeAPIKey(ctx, domainapikey.APIKey{
		ID:        input.APIKeyID,
		UserID:    input.UserID,
		RevokedAt: &revokedAt,
	})
	if err != nil {
		return RevokeAPIKeyOutput{}, fmt.Errorf("revoke api key: %w", err)
	}

	return RevokeAPIKeyOutput{APIKey: apiKeyValue}, nil
}

func (s *AuthServiceImpl) UpdateAPIKeyName(ctx context.Context, input UpdateAPIKeyNameInput) (UpdateAPIKeyNameOutput, error) {
	name := strings.TrimSpace(input.Name)
	if name == "" {
		return UpdateAPIKeyNameOutput{}, fmt.Errorf("validate api key name: %w", domainapikey.ErrInvalidAPIKeyName)
	}

	apiKeyValue, err := s.apiKeyRepository.UpdateAPIKeyName(ctx, domainapikey.APIKey{
		ID:     input.APIKeyID,
		UserID: input.UserID,
		Name:   name,
	})
	if err != nil {
		return UpdateAPIKeyNameOutput{}, fmt.Errorf("update api key name: %w", err)
	}

	return UpdateAPIKeyNameOutput{APIKey: apiKeyValue}, nil
}

func (s *AuthServiceImpl) UpdateMe(ctx context.Context, input UpdateMeInput) (UpdateMeOutput, error) {
	update := domainuser.User{ID: input.UserID, UpdatedAt: s.now()}

	if input.Name != nil {
		name := strings.TrimSpace(*input.Name)
		if name == "" || len(name) > maxNameLength {
			return UpdateMeOutput{}, fmt.Errorf("validate name: %w", domainuser.ErrInvalidName)
		}
		update.Name = name
	}

	if input.DefaultCurrency != nil {
		currency := strings.TrimSpace(*input.DefaultCurrency)
		if !domainuser.IsValidCurrency(currency) {
			return UpdateMeOutput{}, fmt.Errorf("validate default currency: %w", domainuser.ErrInvalidCurrency)
		}
		update.DefaultCurrency = currency
	}

	updatedUser, err := s.userRepository.UpdateUser(ctx, update)
	if err != nil {
		return UpdateMeOutput{}, fmt.Errorf("update user: %w", err)
	}

	return UpdateMeOutput{User: updatedUser}, nil
}

// CompleteOnboarding marks the person as having finished, or skipped, the
// first-run flow. It is idempotent: the first timestamp is the one kept.
func (s *AuthServiceImpl) CompleteOnboarding(ctx context.Context, input CompleteOnboardingInput) (CompleteOnboardingOutput, error) {
	completed, err := s.userRepository.CompleteOnboarding(ctx, domainuser.User{ID: input.UserID, UpdatedAt: s.now()})
	if err != nil {
		return CompleteOnboardingOutput{}, fmt.Errorf("complete onboarding: %w", err)
	}

	return CompleteOnboardingOutput{User: completed}, nil
}

func (s *AuthServiceImpl) authenticateSessionToken(ctx context.Context, tokenValue string) (AuthenticateOutput, error) {
	tokenHash := hashToken(tokenValue)

	storedSession, sessionErr := s.sessionRepository.GetSessionByTokenHash(ctx, domainsession.Session{TokenHash: tokenHash})
	if sessionErr != nil || !storedSession.IsActive(s.now()) {
		return AuthenticateOutput{}, fmt.Errorf("authenticate session: %w", domainsession.ErrInvalidSession)
	}

	foundUser, userErr := s.userRepository.GetUserByID(ctx, domainuser.User{ID: storedSession.UserID})
	if userErr != nil {
		return AuthenticateOutput{}, fmt.Errorf("authenticate user: %w", domainsession.ErrInvalidSession)
	}
	if foundUser.IsDeleted() {
		return AuthenticateOutput{}, fmt.Errorf("authenticate deleted person: %w", domainsession.ErrInvalidSession)
	}

	return AuthenticateOutput{User: foundUser, Session: storedSession}, nil
}

func (s *AuthServiceImpl) authenticateAPIKey(ctx context.Context, tokenValue string) (AuthenticateOutput, error) {
	tokenHash := hashToken(tokenValue)

	storedAPIKey, apiKeyErr := s.apiKeyRepository.GetAPIKeyByTokenHash(ctx, domainapikey.APIKey{TokenHash: tokenHash})
	if apiKeyErr != nil || !storedAPIKey.IsActive() {
		return AuthenticateOutput{}, fmt.Errorf("authenticate api key: %w", domainapikey.ErrInvalidAPIKey)
	}

	foundUser, userErr := s.userRepository.GetUserByID(ctx, domainuser.User{ID: storedAPIKey.UserID})
	if userErr != nil {
		return AuthenticateOutput{}, fmt.Errorf("authenticate user: %w", domainapikey.ErrInvalidAPIKey)
	}
	if foundUser.IsDeleted() {
		return AuthenticateOutput{}, fmt.Errorf("authenticate deleted person: %w", domainapikey.ErrInvalidAPIKey)
	}

	s.recordAPIKeyUse(ctx, storedAPIKey)

	return AuthenticateOutput{User: foundUser, APIKey: storedAPIKey}, nil
}

// recordAPIKeyUse updates last_used_at so the settings page can show when an
// agent connection was last active. It runs at most once per key per minute and
// a failure never blocks the request: the key itself is still valid.
func (s *AuthServiceImpl) recordAPIKeyUse(ctx context.Context, apiKeyValue domainapikey.APIKey) {
	now := s.now()
	if apiKeyValue.LastUsedAt != nil && now.Sub(*apiKeyValue.LastUsedAt) < domainapikey.LastUsedGranularity {
		return
	}

	if err := s.apiKeyRepository.TouchAPIKeyLastUsed(ctx, domainapikey.APIKey{ID: apiKeyValue.ID, LastUsedAt: &now}); err != nil {
		slog.WarnContext(ctx, "record api key use failed", "api_key_id", apiKeyValue.ID.String(), "error", err.Error())
	}
}

// LoginWithApple signs a person in with a verified Sign in with Apple
// authorization. The identity is keyed by Apple's subject, so a returning person
// always lands on the account they already have.
func (s *AuthServiceImpl) LoginWithApple(ctx context.Context, input LoginWithAppleInput) (LoginWithAppleOutput, error) {
	appleSubject := strings.TrimSpace(input.AppleSubject)
	email := strings.TrimSpace(strings.ToLower(input.Email))
	if appleSubject == "" {
		return LoginWithAppleOutput{}, fmt.Errorf("validate apple subject: %w", domainidentity.ErrInvalidSubject)
	}
	if email != "" && !strings.Contains(email, "@") {
		return LoginWithAppleOutput{}, fmt.Errorf("validate email: %w", domainuser.ErrInvalidEmail)
	}

	// Only an address Apple proves and that the person did not hide identifies
	// someone this server already knows: a relay address belongs to one Apple ID
	// alone.
	isPrivateEmail := input.IsPrivateEmail || domainidentity.IsPrivateRelayEmail(email)
	verifiedEmail := ""
	if input.EmailVerified {
		verifiedEmail = email
	}
	authoritative := verifiedEmail != "" && !isPrivateEmail

	identity := domainidentity.Identity{
		ID:                 newID(),
		Provider:           domainidentity.ProviderApple,
		Subject:            appleSubject,
		ClientID:           strings.TrimSpace(input.ClientID),
		Email:              email,
		EmailVerified:      input.EmailVerified,
		EmailAuthoritative: authoritative,
		IsPrivateEmail:     isPrivateEmail,
		RefreshToken:       strings.TrimSpace(input.RefreshToken),
	}

	// Only an address Apple proved and did not hide may authorize an email-based
	// signup; an unverified one is carried so a repeat sign-in can clear what the
	// identity claimed before.
	signupEmail := ""
	if authoritative {
		signupEmail = verifiedEmail
	}

	if err := s.authorizeSignup(ctx, signupEmail, identity, input.InviteToken); err != nil {
		return LoginWithAppleOutput{}, fmt.Errorf("authorize signup: %w", err)
	}

	now := s.now()
	resolved, err := s.signInRepository.ResolveSignIn(ctx, domainidentity.ResolveInput{
		Identity: identity,
		NewUser: domainuser.User{
			ID:              newID(),
			Name:            appleDisplayName(input.Name, email),
			DefaultCurrency: domainuser.DefaultCurrency,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	if err != nil {
		return LoginWithAppleOutput{}, fmt.Errorf("resolve apple account: %w", err)
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, resolved.User.ID)
	if sessionErr != nil {
		return LoginWithAppleOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}

	return LoginWithAppleOutput{User: resolved.User, Session: sessionValue, SessionToken: sessionToken}, nil
}

// authorizeSignup enforces SIGNUP_MODE=invited: a sign-in that would create an
// account needs an existing person, a current invite, or an allowed email.
func (s *AuthServiceImpl) authorizeSignup(ctx context.Context, email string, identity domainidentity.Identity, inviteToken string) error {
	if s.signupPolicy.Mode.Resolved() != domainuser.SignupModeInvited {
		return nil
	}

	exists, err := s.accountExists(ctx, identity)
	if err != nil {
		return err
	}
	if exists || s.signupPolicy.AllowsNewAccount(email) {
		return nil
	}

	fromInvite, err := s.inviteIsCurrent(ctx, inviteToken)
	if err != nil {
		return err
	}
	if fromInvite {
		return nil
	}

	return domainuser.ErrSignupClosed
}

// accountExists answers whether this sign-in already belongs to a person the
// server knows. It must agree with ResolveSignIn: a linked subject, a claimable
// placeholder, or a member whose stored identity is authoritative for the same
// address. Anything else would create a new person and needs an invite.
func (s *AuthServiceImpl) accountExists(ctx context.Context, identity domainidentity.Identity) (bool, error) {
	_, subjectErr := s.signInRepository.GetUserByIdentity(ctx, identity)
	switch {
	case subjectErr == nil:
		return true, nil
	case !errors.Is(subjectErr, domainuser.ErrUserNotFound):
		return false, fmt.Errorf("find person by sign-in subject: %w", subjectErr)
	}

	if email := identity.ClaimableEmail(); email != "" {
		byEmail, emailErr := s.userRepository.GetUserByEmail(ctx, domainuser.User{Email: email})
		switch {
		case emailErr == nil && byEmail.IsPlaceholder():
			return true, nil
		case emailErr != nil && !errors.Is(emailErr, domainuser.ErrUserNotFound):
			return false, fmt.Errorf("find person by email: %w", emailErr)
		}
	}

	if identity.EmailAuthoritative && identity.NormalizedEmail() != "" {
		_, ownerErr := s.signInRepository.GetUserByAuthoritativeEmail(ctx, identity)
		switch {
		case ownerErr == nil:
			return true, nil
		case !errors.Is(ownerErr, domainuser.ErrUserNotFound):
			return false, fmt.Errorf("find person by authoritative email: %w", ownerErr)
		}
	}

	return false, nil
}

func (s *AuthServiceImpl) inviteIsCurrent(ctx context.Context, inviteToken string) (bool, error) {
	tokenValue := strings.TrimSpace(inviteToken)
	if tokenValue == "" || s.inviteRepository == nil {
		return false, nil
	}

	group, err := s.inviteRepository.GetGroupByInviteToken(ctx, tokenValue)
	if err == nil {
		return !group.IsArchived(), nil
	}
	if errors.Is(err, domaingroup.ErrInviteNotFound) || errors.Is(err, domaingroup.ErrGroupNotFound) {
		return false, nil
	}

	return false, fmt.Errorf("check invite token: %w", err)
}

func (s *AuthServiceImpl) createSession(ctx context.Context, userID uuid.UUID) (domainsession.Session, string, error) {
	return createSession(ctx, s.sessionRepository, userID, s.sessionTTL, s.now())
}

// createSession issues the session every sign-in path returns: a random token
// the client keeps and the store only sees as its hash.
func createSession(
	ctx context.Context,
	sessionRepository SessionRepository,
	userID uuid.UUID,
	sessionTTL time.Duration,
	now time.Time,
) (domainsession.Session, string, error) {
	sessionToken, tokenHash, err := newSessionToken()
	if err != nil {
		return domainsession.Session{}, "", err
	}

	createdSession, sessionErr := sessionRepository.CreateSession(ctx, domainsession.Session{
		ID:        newID(),
		UserID:    userID,
		TokenHash: tokenHash,
		ExpiresAt: now.Add(sessionTTL),
		CreatedAt: now,
	})
	if sessionErr != nil {
		return domainsession.Session{}, "", fmt.Errorf("create session: %w", sessionErr)
	}

	return createdSession, sessionToken, nil
}

func newSessionToken() (string, string, error) {
	secret, err := token.New()
	if err != nil {
		return "", "", err
	}

	return secret.Raw, secret.Hash, nil
}

func newAPIKeyToken() (string, string, error) {
	return domainapikey.NewToken()
}

func hashToken(value string) string {
	return token.Hash(value)
}

// appleDisplayName names a person Apple just signed in for the first time. Apple
// shares the name only on that first authorization, so later sign-ins fall back
// to the email local part and, without one, to a neutral name.
func appleDisplayName(name string, email string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed != "" {
		return truncateName(trimmed)
	}

	local, _, found := strings.Cut(strings.TrimSpace(email), "@")
	if found && local != "" {
		return truncateName(local)
	}

	return unknownAppleName
}

// truncateName keeps a name inside the users.name CHECK constraint.
func truncateName(name string) string {
	runes := []rune(name)
	if len(runes) <= maxNameLength {
		return name
	}

	return string(runes[:maxNameLength])
}

// displayName keeps users.name valid when Google returns no name: it falls
// back to the email local part, which is what the person would recognize.
func displayName(name string, email string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed != "" {
		return trimmed
	}

	local, _, found := strings.Cut(strings.TrimSpace(email), "@")
	if !found || local == "" {
		return "Member"
	}

	return local
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
