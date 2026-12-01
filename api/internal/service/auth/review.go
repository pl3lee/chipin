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
	// bcrypt hashes the first 72 bytes of a password and refuses a longer one,
	// so the password is cut first: a long password is then a wrong password,
	// not a server error.
	maxPasswordBytes = 72
)

// reviewAttemptKey is the counter of failed review sign-ins. It names no
// person and no address: the limit is per server, not per caller, because the
// API sits behind proxies whose client address means nothing.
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

// ReviewAttemptLimiter counts failed review sign-ins for the whole server.
type ReviewAttemptLimiter interface {
	Blocked(ctx context.Context, key string, limit int64) (bool, error)
	Record(ctx context.Context, key string, window time.Duration) error
}

// ReviewSignInServiceImpl is the App Review password sign-in. It signs in the
// one person whose review identity exists and never links, claims or takes over
// a person by email: a password that matches signs in exactly the fixed subject
// the admin command made, if that person still owns the address.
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

	blocked, err := s.limiter.Blocked(ctx, reviewAttemptKey, reviewAttemptLimit)
	if err != nil {
		return ReviewSignInOutput{}, fmt.Errorf("check review sign-in attempts: %w", err)
	}
	if blocked {
		return ReviewSignInOutput{}, ErrReviewSignInRateLimited
	}

	// Both checks always run, so a wrong address costs the same work as a wrong
	// password and the one refusal says nothing about which was wrong.
	emailMatches := subtle.ConstantTimeCompare(
		[]byte(strings.TrimSpace(strings.ToLower(input.Email))),
		[]byte(s.account.Email),
	) == 1
	passwordErr := bcrypt.CompareHashAndPassword([]byte(s.account.PasswordHash), truncatePassword(input.Password))
	if !emailMatches || passwordErr != nil {
		return ReviewSignInOutput{}, s.refuse(ctx)
	}

	person, err := s.signIn.GetUserByIdentity(ctx, domainidentity.Identity{
		Provider: domainidentity.ProviderReview,
		Subject:  domainidentity.ReviewSubject,
	})
	switch {
	case errors.Is(err, domainuser.ErrUserNotFound):
		return ReviewSignInOutput{}, s.refuse(ctx)
	case err != nil:
		return ReviewSignInOutput{}, fmt.Errorf("find review person: %w", err)
	}

	// The address is claimed by the review person alone. If another person owns
	// it, the sign-in refuses instead of taking the address over.
	owner, err := s.users.GetUserByEmail(ctx, domainuser.User{Email: s.account.Email})
	switch {
	case errors.Is(err, domainuser.ErrUserNotFound):
	case err != nil:
		return ReviewSignInOutput{}, fmt.Errorf("find owner of the review address: %w", err)
	case owner.ID != person.ID:
		return ReviewSignInOutput{}, s.refuse(ctx)
	}

	session, token, err := createSession(ctx, s.sessions, person.ID, s.sessionTTL, s.now())
	if err != nil {
		return ReviewSignInOutput{}, err
	}

	return ReviewSignInOutput{User: person, Session: session, SessionToken: token}, nil
}

// refuse records one failed attempt and answers the one refusal. A counter that
// cannot be written refuses the sign-in too: without it the password could be
// guessed without limit.
func (s *ReviewSignInServiceImpl) refuse(ctx context.Context) error {
	if err := s.limiter.Record(ctx, reviewAttemptKey, reviewAttemptWindow); err != nil {
		return fmt.Errorf("record failed review sign-in: %w", err)
	}

	return ErrReviewSignInInvalidCredentials
}

func truncatePassword(password string) []byte {
	if len(password) <= maxPasswordBytes {
		return []byte(password)
	}

	return []byte(password[:maxPasswordBytes])
}
