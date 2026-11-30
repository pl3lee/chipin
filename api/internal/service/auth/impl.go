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
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/token"
)

const maxNameLength = 80

type AuthServiceImpl struct {
	userRepository    UserRepository
	apiKeyRepository  APIKeyRepository
	sessionRepository SessionRepository
	inviteRepository  InviteRepository
	signupPolicy      domainuser.SignupPolicy
	sessionTTL        time.Duration
	now               func() time.Time
}

func NewAuthService(
	userRepository UserRepository,
	apiKeyRepository APIKeyRepository,
	sessionRepository SessionRepository,
	inviteRepository InviteRepository,
	signupPolicy domainuser.SignupPolicy,
	sessionTTL time.Duration,
) *AuthServiceImpl {
	return &AuthServiceImpl{
		userRepository:    userRepository,
		apiKeyRepository:  apiKeyRepository,
		sessionRepository: sessionRepository,
		inviteRepository:  inviteRepository,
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

	if err := s.authorizeSignup(ctx, googleSubject, email, input.InviteToken); err != nil {
		return LoginWithGoogleOutput{}, fmt.Errorf("authorize signup: %w", err)
	}

	userValue, err := s.resolveGoogleAccount(ctx, domainuser.User{
		GoogleSubject: googleSubject,
		Email:         email,
		Name:          strings.TrimSpace(input.Name),
		AvatarURL:     strings.TrimSpace(input.AvatarURL),
	})
	if err != nil {
		return LoginWithGoogleOutput{}, fmt.Errorf("resolve google account: %w", err)
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, userValue.ID)
	if sessionErr != nil {
		return LoginWithGoogleOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}

	return LoginWithGoogleOutput{User: userValue, Session: sessionValue, SessionToken: sessionToken}, nil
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
	if err := s.authorizeSignup(ctx, googleSubject, email, ""); err != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("authorize signup: %w", err)
	}

	userValue, err := s.resolveGoogleAccount(ctx, domainuser.User{
		GoogleSubject: googleSubject,
		Email:         email,
		Name:          name,
		AvatarURL:     "",
	})
	if err != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("resolve google account: %w", err)
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, userValue.ID)
	if sessionErr != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}

	return CreateTestSessionOutput{User: userValue, Session: sessionValue, SessionToken: sessionToken}, nil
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

// authorizeSignup enforces SIGNUP_MODE=invited: a sign-in that would create an
// account needs an existing person, a current invite, or an allowed email.
func (s *AuthServiceImpl) authorizeSignup(ctx context.Context, googleSubject, email, inviteToken string) error {
	if s.signupPolicy.Mode.Resolved() != domainuser.SignupModeInvited {
		return nil
	}

	exists, err := s.accountExists(ctx, googleSubject, email)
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

func (s *AuthServiceImpl) accountExists(ctx context.Context, googleSubject, email string) (bool, error) {
	_, subjectErr := s.userRepository.GetUserByGoogleSubject(ctx, domainuser.User{GoogleSubject: googleSubject})
	switch {
	case subjectErr == nil:
		return true, nil
	case !errors.Is(subjectErr, domainuser.ErrUserNotFound):
		return false, fmt.Errorf("find person by google subject: %w", subjectErr)
	}

	if strings.TrimSpace(email) == "" {
		return false, nil
	}

	byEmail, emailErr := s.userRepository.GetUserByEmail(ctx, domainuser.User{Email: email})
	switch {
	case emailErr == nil:
		return byEmail.IsPlaceholder(), nil
	case !errors.Is(emailErr, domainuser.ErrUserNotFound):
		return false, fmt.Errorf("find person by email: %w", emailErr)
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

func (s *AuthServiceImpl) resolveGoogleAccount(ctx context.Context, candidate domainuser.User) (domainuser.User, error) {
	now := s.now()
	resolvedUser, err := s.userRepository.ResolveGoogleAccount(ctx, domainuser.User{
		ID:              newID(),
		GoogleSubject:   candidate.GoogleSubject,
		Email:           candidate.Email,
		Name:            displayName(candidate.Name, candidate.Email),
		AvatarURL:       candidate.AvatarURL,
		DefaultCurrency: domainuser.DefaultCurrency,
		CreatedAt:       now,
		UpdatedAt:       now,
	})
	if err != nil {
		return domainuser.User{}, fmt.Errorf("resolve google account: %w", err)
	}
	return resolvedUser, nil
}

func (s *AuthServiceImpl) createSession(ctx context.Context, userID uuid.UUID) (domainsession.Session, string, error) {
	now := s.now()
	sessionToken, tokenHash, err := newSessionToken()
	if err != nil {
		return domainsession.Session{}, "", err
	}

	createdSession, sessionErr := s.sessionRepository.CreateSession(ctx, domainsession.Session{
		ID:        newID(),
		UserID:    userID,
		TokenHash: tokenHash,
		ExpiresAt: now.Add(s.sessionTTL),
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
