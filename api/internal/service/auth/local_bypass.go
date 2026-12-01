package auth

import (
	"context"
	"fmt"
	"time"

	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

const (
	LocalBypassEmail = "dev@chipin.local"
	LocalBypassName  = "Dev User"
)

const localBypassSubjectPrefix = "local-bypass:"

// EnsureLocalBypassUser resolves the local bypass stand-in user, creating it on
// first use. The fixed subject keeps repeated calls on the same user row.
func EnsureLocalBypassUser(ctx context.Context, signInRepository LocalBypassUserRepository) (domainuser.User, error) {
	now := time.Now().UTC()
	resolved, err := signInRepository.ResolveSignIn(ctx, domainidentity.ResolveInput{
		Identity: domainidentity.Identity{
			ID:                 newID(),
			Provider:           domainidentity.ProviderGoogle,
			Subject:            localBypassSubjectPrefix + LocalBypassEmail,
			Email:              LocalBypassEmail,
			EmailVerified:      true,
			EmailAuthoritative: true,
			CreatedAt:          now,
			UpdatedAt:          now,
		},
		// The local person is made complete: a developer's first request must
		// land in the app, not in a first-run flow that only the first launch
		// after a reset would show.
		NewUser: domainuser.User{
			ID:              newID(),
			Name:            LocalBypassName,
			DefaultCurrency: domainuser.DefaultCurrency,
			OnboardedAt:     now,
			CreatedAt:       now,
			UpdatedAt:       now,
		},
	})
	if err != nil {
		return domainuser.User{}, fmt.Errorf("resolve local bypass user: %w", err)
	}

	return resolved.User, nil
}

type LocalBypassServiceImpl struct {
	signInRepository  LocalBypassUserRepository
	sessionRepository SessionRepository
	sessionTTL        time.Duration
	now               func() time.Time
}

func NewLocalBypassService(
	signInRepository LocalBypassUserRepository,
	sessionRepository SessionRepository,
	sessionTTL time.Duration,
) *LocalBypassServiceImpl {
	return &LocalBypassServiceImpl{
		signInRepository:  signInRepository,
		sessionRepository: sessionRepository,
		sessionTTL:        sessionTTL,
		now:               func() time.Time { return time.Now().UTC() },
	}
}

func (s *LocalBypassServiceImpl) EnsureUser(ctx context.Context) (domainuser.User, error) {
	return EnsureLocalBypassUser(ctx, s.signInRepository)
}

func (s *LocalBypassServiceImpl) CreateSession(ctx context.Context) (LocalBypassSession, error) {
	user, err := s.EnsureUser(ctx)
	if err != nil {
		return LocalBypassSession{}, err
	}

	now := s.now()
	sessionToken, tokenHash, err := newSessionToken()
	if err != nil {
		return LocalBypassSession{}, fmt.Errorf("new local bypass session token: %w", err)
	}

	createdSession, sessionErr := s.sessionRepository.CreateSession(ctx, domainsession.Session{
		ID:        newID(),
		UserID:    user.ID,
		TokenHash: tokenHash,
		ExpiresAt: now.Add(s.sessionTTL),
		CreatedAt: now,
	})
	if sessionErr != nil {
		return LocalBypassSession{}, fmt.Errorf("create local bypass session: %w", sessionErr)
	}

	return LocalBypassSession{User: user, Session: createdSession, Token: sessionToken}, nil
}
