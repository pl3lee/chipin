package auth

import (
	"context"
	"crypto/subtle"
	"errors"
	"fmt"
	"strings"
	"time"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"golang.org/x/crypto/bcrypt"
)

const (
	reviewAttemptLimit  = 10
	reviewAttemptWindow = 15 * time.Minute
	// bcrypt reads 72 bytes and refuses more, so a longer password is cut and
	// then refused.
	maxPasswordBytes = 72
)

// reviewAttemptKey counts failed review sign-ins for the whole server: it names
// no person and no address.
const reviewAttemptKey = "review_sign_in:failures"

// ReviewAccount is the App Review credential this server was started with.
type ReviewAccount struct {
	Email        string
	PasswordHash string
}

func (a ReviewAccount) Configured() bool {
	return a.Email != "" && a.PasswordHash != ""
}

type ReviewSignInInput struct {
	Email    string
	Password string
}

type ReviewSignInOutput struct {
	User         domainuser.User
	Session      domainsession.Session
	SessionToken string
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

func (s *ReviewSignInServiceImpl) Login(ctx context.Context, input ReviewSignInInput) (ReviewSignInOutput, error) {
	if !s.account.Configured() {
		return ReviewSignInOutput{}, errors.New("review account is not configured")
	}

	allowed, err := s.limiter.Reserve(ctx, reviewAttemptKey, reviewAttemptLimit, reviewAttemptWindow)
	if err != nil {
		return ReviewSignInOutput{}, fmt.Errorf("reserve review sign-in attempt: %w", err)
	}
	if !allowed {
		return ReviewSignInOutput{}, ErrReviewSignInRateLimited
	}

	// The address check and the hash check always run, so a refusal says nothing
	// about which was wrong.
	password := []byte(input.Password)
	tooLong := len(password) > maxPasswordBytes
	if tooLong {
		password = password[:maxPasswordBytes]
	}
	emailMatches := subtle.ConstantTimeCompare(
		[]byte(strings.TrimSpace(strings.ToLower(input.Email))),
		[]byte(s.account.Email),
	) == 1
	passwordErr := bcrypt.CompareHashAndPassword([]byte(s.account.PasswordHash), password)
	if !emailMatches || passwordErr != nil || tooLong {
		return ReviewSignInOutput{}, ErrReviewSignInInvalidCredentials
	}

	person, err := s.signIn.GetUserByIdentity(ctx, domainidentity.Identity{
		Provider: domainidentity.ProviderReview,
		Subject:  domainidentity.ReviewSubject,
	})
	switch {
	case errors.Is(err, domainuser.ErrUserNotFound):
		return ReviewSignInOutput{}, ErrReviewSignInInvalidCredentials
	case err != nil:
		return ReviewSignInOutput{}, fmt.Errorf("find review person: %w", err)
	}

	owner, err := s.users.GetUserByEmail(ctx, domainuser.User{Email: s.account.Email})
	switch {
	case errors.Is(err, domainuser.ErrUserNotFound):
	case err != nil:
		return ReviewSignInOutput{}, fmt.Errorf("find owner of the review address: %w", err)
	case owner.ID != person.ID:
		return ReviewSignInOutput{}, ErrReviewSignInInvalidCredentials
	}

	session, token, err := createSession(ctx, s.sessions, person.ID, s.sessionTTL, s.now())
	if err != nil {
		return ReviewSignInOutput{}, err
	}

	if err := s.limiter.Release(ctx, reviewAttemptKey); err != nil {
		return ReviewSignInOutput{}, fmt.Errorf("release review sign-in attempt: %w", err)
	}

	return ReviewSignInOutput{User: person, Session: session, SessionToken: token}, nil
}
