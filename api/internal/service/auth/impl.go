package auth

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	signincode "github.com/pl3lee/chipin/api/internal/service/signincode"
	"github.com/pl3lee/chipin/api/internal/token"
)

const maxNameLength = 80

const fallbackName = "ChipIn user"

type AuthServiceImpl struct {
	userRepository    UserRepository
	oauthRepository   OAuthTokenRepository
	sessionRepository SessionRepository
	inviteRepository  InviteRepository
	signInRepository  SignInIdentityRepository
	appleTokenRevoker AppleTokenRevoker
	signupPolicy      domainuser.SignupPolicy
	sessionTTL        time.Duration
	analytics         domainanalytics.Recorder
	now               func() time.Time
	emailCodes        EmailSignInCodes
}

func (s *AuthServiceImpl) StartEmailSignIn(ctx context.Context, rawAddress string) error {
	if s.emailCodes == nil {
		return errors.New("email sign-in is not configured")
	}
	_, err := s.emailCodes.Send(ctx, rawAddress)
	if errors.Is(err, signincode.ErrTooManyAttempts) {
		return ErrEmailTooManyAttempts
	}
	if errors.Is(err, signincode.ErrUnavailable) {
		return fmt.Errorf("send email sign-in: %w", ErrEmailUnavailable)
	}
	return err
}

func (s *AuthServiceImpl) LoginWithEmail(ctx context.Context, input LoginWithEmailInput) (LoginOutput, error) {
	if s.emailCodes == nil {
		return LoginOutput{}, errors.New("email sign-in is not configured")
	}
	address, err := s.emailCodes.Check(ctx, input.Email, input.Code)
	if errors.Is(err, signincode.ErrExpired) {
		return LoginOutput{}, ErrEmailCodeExpired
	}
	if errors.Is(err, signincode.ErrInvalidCode) {
		return LoginOutput{}, ErrEmailInvalidCode
	}
	if err != nil {
		return LoginOutput{}, err
	}
	local := strings.SplitN(address, "@", 2)[0]
	return s.signIn(ctx, signInRequest{identity: domainidentity.Identity{ID: newID(), Provider: domainidentity.ProviderEmail, Subject: address, Email: address, EmailVerified: true, EmailAuthoritative: true}, signupEmail: address, name: local, inviteToken: input.InviteToken})
}

func NewAuthService(
	userRepository UserRepository,
	oauthRepository OAuthTokenRepository,
	sessionRepository SessionRepository,
	inviteRepository InviteRepository,
	signInRepository SignInIdentityRepository,
	appleTokenRevoker AppleTokenRevoker,
	signupPolicy domainuser.SignupPolicy,
	sessionTTL time.Duration,
	analytics domainanalytics.Recorder,
	emailCodes EmailSignInCodes) *AuthServiceImpl {
	service := &AuthServiceImpl{
		userRepository:    userRepository,
		oauthRepository:   oauthRepository,
		sessionRepository: sessionRepository,
		inviteRepository:  inviteRepository,
		signInRepository:  signInRepository,
		appleTokenRevoker: appleTokenRevoker,
		signupPolicy:      signupPolicy,
		sessionTTL:        sessionTTL,
		analytics:         analytics,
		now:               func() time.Time { return time.Now().UTC() },
	}
	service.emailCodes = emailCodes
	return service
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

	return s.signIn(ctx, signInRequest{
		identity:    identity,
		signupEmail: verifiedEmail,
		name:        newPersonName(input.Name, verifiedEmail),
		avatarURL:   input.AvatarURL,
		inviteToken: input.InviteToken,
	})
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

	// NewUser applies only when the sign-in creates a person.
	var onboardedAt time.Time
	if !input.NeedsOnboarding {
		onboardedAt = now
	}

	resolved, err := s.signInRepository.ResolveSignIn(ctx, domainidentity.ResolveInput{
		Identity: identity,
		NewUser: domainuser.User{
			ID:              newID(),
			Name:            moderation.Filter(name),
			DefaultCurrency: domainuser.DefaultCurrency,
			OnboardedAt:     onboardedAt,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	if err != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("resolve test account: %w", err)
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, resolved.User.ID)
	if sessionErr != nil {
		return CreateTestSessionOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}
	if resolved.NewPerson {
		moderation.Mask(ctx, moderation.DisplayName, name)
	}

	return CreateTestSessionOutput{User: resolved.User, Session: sessionValue, SessionToken: sessionToken}, nil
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
	case strings.TrimSpace(input.AccessToken) != "":
		return s.authenticateAccessToken(ctx, input.AccessToken)
	case strings.TrimSpace(input.SessionToken) != "":
		return s.authenticateSessionToken(ctx, input.SessionToken)
	default:
		return AuthenticateOutput{}, fmt.Errorf("authenticate credentials: %w", domainsession.ErrInvalidSession)
	}
}

func (s *AuthServiceImpl) UpdateMe(ctx context.Context, input UpdateMeInput) (UpdateMeOutput, error) {
	update := domainuser.User{ID: input.UserID, UpdatedAt: s.now()}

	if input.Name != nil {
		name := strings.TrimSpace(*input.Name)
		if name == "" || utf8.RuneCountInString(name) > maxNameLength {
			return UpdateMeOutput{}, fmt.Errorf("validate name: %w", domainuser.ErrInvalidName)
		}
		update.Name = moderation.Mask(ctx, moderation.DisplayName, name)
	}

	if input.DefaultCurrency != nil {
		currency, err := money.ParseCurrency(*input.DefaultCurrency)
		if err != nil {
			return UpdateMeOutput{}, fmt.Errorf("validate default currency: %w", domainuser.ErrInvalidCurrency)
		}
		update.DefaultCurrency = currency.String()
	}

	updatedUser, err := s.userRepository.UpdateUser(ctx, update)
	if err != nil {
		return UpdateMeOutput{}, fmt.Errorf("update user: %w", err)
	}

	return UpdateMeOutput{User: updatedUser}, nil
}

// CompleteOnboarding finishes the first-run flow; the first timestamp wins.
func (s *AuthServiceImpl) CompleteOnboarding(ctx context.Context, input CompleteOnboardingInput) (CompleteOnboardingOutput, error) {
	completed, err := s.userRepository.CompleteOnboarding(ctx, domainuser.User{ID: input.UserID, OnboardedAt: s.now()})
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

// authenticateAccessToken resolves an OAuth access token to the person the grant
// acts for. An expired, revoked or unknown token is one answer: the caller gets
// 401 and starts the flow again.
func (s *AuthServiceImpl) authenticateAccessToken(ctx context.Context, tokenValue string) (AuthenticateOutput, error) {
	stored, tokenErr := s.oauthRepository.GetAccessTokenByHash(ctx, hashToken(tokenValue))
	if tokenErr != nil {
		return AuthenticateOutput{}, fmt.Errorf("authenticate access token: %w", domainoauth.ErrInvalidToken)
	}

	now := s.now()
	if !stored.IsActive(now) {
		return AuthenticateOutput{}, fmt.Errorf("authenticate expired or revoked access token: %w", domainoauth.ErrInvalidToken)
	}

	grant, grantErr := s.oauthRepository.GetGrant(ctx, stored.GrantID)
	if grantErr != nil || !grant.IsActive() {
		return AuthenticateOutput{}, fmt.Errorf("authenticate access token of a revoked grant: %w", domainoauth.ErrInvalidToken)
	}

	foundUser, userErr := s.userRepository.GetUserByID(ctx, domainuser.User{ID: grant.UserID})
	if userErr != nil || foundUser.IsDeleted() {
		return AuthenticateOutput{}, fmt.Errorf("authenticate person of an access token: %w", domainoauth.ErrInvalidToken)
	}

	s.recordGrantUse(ctx, grant)

	return AuthenticateOutput{User: foundUser, Grant: grant}, nil
}

// recordGrantUse updates the connection's last use at most once a minute, so a
// busy agent does not write a row per request. A failure never blocks the call.
func (s *AuthServiceImpl) recordGrantUse(ctx context.Context, grant domainoauth.Grant) {
	now := s.now()
	if grant.IsUsedSince(now, domainoauth.LastUsedGranularity) {
		return
	}

	if err := s.oauthRepository.TouchGrantLastUsed(ctx, domainoauth.Grant{ID: grant.ID, LastUsedAt: &now}); err != nil {
		slog.WarnContext(ctx, "record agent connection use failed", "grant_id", grant.ID.String(), "error", err.Error())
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

	return s.signIn(ctx, signInRequest{
		identity:    identity,
		signupEmail: signupEmail,
		name:        newPersonName(input.Name, email),
		inviteToken: input.InviteToken,
	})
}

type signInRequest struct {
	identity    domainidentity.Identity
	signupEmail string
	name        string
	avatarURL   string
	inviteToken string
}

func (s *AuthServiceImpl) signIn(ctx context.Context, request signInRequest) (LoginOutput, error) {
	if err := s.authorizeSignup(ctx, request.signupEmail, request.identity, request.inviteToken); err != nil {
		return LoginOutput{}, fmt.Errorf("authorize signup: %w", err)
	}

	now := s.now()
	name := moderation.Filter(request.name)
	resolved, err := s.signInRepository.ResolveSignIn(ctx, domainidentity.ResolveInput{
		Identity: request.identity,
		NewUser: domainuser.User{
			ID:              newID(),
			Name:            name,
			AvatarURL:       strings.TrimSpace(request.avatarURL),
			DefaultCurrency: domainuser.DefaultCurrency,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	if err != nil {
		return LoginOutput{}, fmt.Errorf("resolve %s account: %w", request.identity.Provider, err)
	}

	sessionValue, sessionToken, sessionErr := s.createSession(ctx, resolved.User.ID)
	if sessionErr != nil {
		return LoginOutput{}, fmt.Errorf("create session: %w", sessionErr)
	}

	if resolved.NewPerson {
		moderation.Mask(ctx, moderation.DisplayName, request.name)
	}
	s.reportSignUp(ctx, resolved, request.identity.Provider)
	domainanalytics.RecordWithProperties(ctx, s.analytics, resolved.User.ID.String(), domainanalytics.EventSignInCompleted, "", domainanalytics.EventProperties{Provider: string(request.identity.Provider)})

	return LoginOutput{User: resolved.User, Session: sessionValue, SessionToken: sessionToken}, nil
}

// reportSignUp records the product event for a sign-in that created a person.
// A returning person, a claimed placeholder and a local bypass sign-in record
// nothing.
func (s *AuthServiceImpl) reportSignUp(ctx context.Context, resolved domainidentity.Resolved, provider domainidentity.Provider) {
	if !resolved.NewPerson {
		return
	}

	s.analytics.SignedUp(ctx, resolved.User.ID.String(), domainanalytics.SignedUpProperties{Provider: string(provider)})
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

func hashToken(value string) string {
	return token.Hash(value)
}

func newPersonName(name string, email string) string {
	candidate := strings.TrimSpace(name)
	if candidate == "" {
		if local, _, found := strings.Cut(strings.TrimSpace(email), "@"); found {
			candidate = strings.TrimSpace(local)
		}
	}
	if candidate == "" {
		candidate = fallbackName
	}

	runes := []rune(candidate)
	if len(runes) > maxNameLength {
		return string(runes[:maxNameLength])
	}

	return candidate
}

func newID() uuid.UUID {
	id, err := uuid.NewV7()
	if err != nil {
		panic(err)
	}

	return id
}
