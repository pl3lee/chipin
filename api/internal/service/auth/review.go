package auth

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"strings"
	"time"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsignincode "github.com/pl3lee/chipin/api/internal/domain/signincode"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

const (
	reviewAttemptLimit  = 10
	reviewAttemptWindow = 15 * time.Minute
)

// reviewAttemptKey counts failed review sign-ins for the whole server: it names
// no person and no address.
const reviewAttemptKey = "review_sign_in:failures"

// ReviewAccount is the App Review credential this server was started with.
type ReviewAccount struct {
	Email string
	Code  string
}

func (a ReviewAccount) Configured() bool {
	return a.Email != "" && a.Code != ""
}

// ReviewAttemptLimiter reserves failed review sign-in attempts.
type ReviewAttemptLimiter interface {
	Reserve(ctx context.Context, key string, limit int64, window time.Duration) (bool, error)
	Release(ctx context.Context, key string) error
}

// ReviewSignInServiceImpl signs in the fixed review identity and never links or
// claims a person by email.
type ReviewSignInServiceImpl struct {
	account    ReviewAccount
	limiter    ReviewAttemptLimiter
	users      UserRepository
	signIn     SignInIdentityRepository
	sessions   SessionRepository
	sessionTTL time.Duration
	now        func() time.Time
}

func NewReviewSignInService(
	account ReviewAccount,
	limiter ReviewAttemptLimiter,
	users UserRepository,
	signIn SignInIdentityRepository,
	sessions SessionRepository,
	sessionTTL time.Duration,
) *ReviewSignInServiceImpl {
	return &ReviewSignInServiceImpl{
		account:    account,
		limiter:    limiter,
		users:      users,
		signIn:     signIn,
		sessions:   sessions,
		sessionTTL: sessionTTL,
		now:        func() time.Time { return time.Now().UTC() },
	}
}

func (s *ReviewSignInServiceImpl) IsReviewAddress(rawEmail string) bool {
	return s.account.Configured() && strings.TrimSpace(strings.ToLower(rawEmail)) == s.account.Email
}

func (s *ReviewSignInServiceImpl) SignIn(ctx context.Context, rawCode string) (LoginOutput, error) {
	if !s.account.Configured() {
		return LoginOutput{}, errors.New("review account is not configured")
	}
	allowed, err := s.limiter.Reserve(ctx, reviewAttemptKey, reviewAttemptLimit, reviewAttemptWindow)
	if err != nil {
		return LoginOutput{}, fmt.Errorf("reserve review sign-in attempt: %w", err)
	}
	if !allowed {
		return LoginOutput{}, domainsignincode.ErrTooManyAttempts
	}

	code := domainsignincode.NormalizeCode(rawCode)
	codeMatches := subtle.ConstantTimeCompare([]byte(code), []byte(s.account.Code)) == 1
	if !codeMatches {
		return LoginOutput{}, domainsignincode.ErrInvalidCode
	}

	person, err := s.signIn.GetUserByIdentity(ctx, domainidentity.Identity{
		Provider: domainidentity.ProviderReview,
		Subject:  domainidentity.ReviewSubject,
	})
	switch {
	case errors.Is(err, domainuser.ErrUserNotFound):
		return LoginOutput{}, domainsignincode.ErrInvalidCode
	case err != nil:
		return LoginOutput{}, fmt.Errorf("find review person: %w", err)
	}

	owner, err := s.users.GetUserByEmail(ctx, domainuser.User{Email: s.account.Email})
	switch {
	case errors.Is(err, domainuser.ErrUserNotFound):
	case err != nil:
		return LoginOutput{}, fmt.Errorf("find owner of the review address: %w", err)
	case owner.ID != person.ID:
		return LoginOutput{}, domainsignincode.ErrInvalidCode
	}

	session, token, err := createSession(ctx, s.sessions, person.ID, s.sessionTTL, s.now())
	if err != nil {
		return LoginOutput{}, err
	}
	if err := s.limiter.Release(ctx, reviewAttemptKey); err != nil {
		return LoginOutput{}, fmt.Errorf("release review sign-in attempt: %w", err)
	}

	return LoginOutput{User: person, Session: session, SessionToken: token}, nil
}
