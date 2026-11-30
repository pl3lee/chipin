package auth

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestLocalBypassServiceImpl_EnsureUser(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	storedUser := domainuser.User{
		ID:              uuid.MustParse("0195df03-b401-7000-8000-0000000000a1"),
		HasIdentity:     true,
		Email:           LocalBypassEmail,
		Name:            LocalBypassName,
		DefaultCurrency: domainuser.DefaultCurrency,
	}

	signInRepository := NewSignInIdentityRepositoryMock(t)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.MatchedBy(func(input domainidentity.ResolveInput) bool {
		return input.Identity.Provider == domainidentity.ProviderGoogle &&
			input.Identity.Subject == "local-bypass:"+LocalBypassEmail &&
			input.Identity.Email == LocalBypassEmail &&
			input.Identity.EmailVerified &&
			input.Identity.EmailAuthoritative &&
			input.NewUser.ID != uuid.Nil &&
			input.NewUser.Name == LocalBypassName &&
			input.NewUser.DefaultCurrency == domainuser.DefaultCurrency &&
			!input.NewUser.CreatedAt.IsZero() &&
			input.NewUser.UpdatedAt.Equal(input.NewUser.CreatedAt)
	})).Return(domainidentity.Resolved{User: storedUser}, nil)

	service := NewLocalBypassService(signInRepository, NewSessionRepositoryMock(t), time.Hour)

	user, err := service.EnsureUser(ctx)

	require.NoError(t, err)
	require.Empty(t, cmp.Diff(storedUser, user))
}

func TestLocalBypassServiceImpl_EnsureUserError(t *testing.T) {
	t.Parallel()

	signInRepository := NewSignInIdentityRepositoryMock(t)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).Return(domainidentity.Resolved{}, assert.AnError)

	service := NewLocalBypassService(signInRepository, NewSessionRepositoryMock(t), time.Hour)

	_, err := service.EnsureUser(context.Background())

	require.ErrorIs(t, err, assert.AnError)
}

func TestLocalBypassServiceImpl_CreateSession(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	sessionTTL := 24 * time.Hour
	bypassUser := domainuser.User{
		ID:              uuid.MustParse("0195df03-b401-7000-8000-0000000000a2"),
		HasIdentity:     true,
		Email:           LocalBypassEmail,
		Name:            LocalBypassName,
		DefaultCurrency: domainuser.DefaultCurrency,
	}

	signInRepository := NewSignInIdentityRepositoryMock(t)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).Return(domainidentity.Resolved{User: bypassUser}, nil)

	sessionRepository := NewSessionRepositoryMock(t)
	sessionRepository.EXPECT().CreateSession(mock.Anything, mock.MatchedBy(func(input domainsession.Session) bool {
		return input.ID != uuid.Nil && input.UserID == bypassUser.ID && input.TokenHash != "" && !input.CreatedAt.IsZero()
	})).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
		return input, nil
	})

	service := NewLocalBypassService(signInRepository, sessionRepository, sessionTTL)

	out, err := service.CreateSession(ctx)

	require.NoError(t, err)
	require.NotEmpty(t, out.Token)
	require.Empty(t, cmp.Diff(bypassUser, out.User))
	require.Equal(t, bypassUser.ID, out.Session.UserID)
	require.Equal(t, hashToken(out.Token), out.Session.TokenHash)
	require.Equal(t, sessionTTL, out.Session.ExpiresAt.Sub(out.Session.CreatedAt))
}

func TestLocalBypassServiceImpl_CreateSessionError(t *testing.T) {
	t.Parallel()

	signInRepository := NewSignInIdentityRepositoryMock(t)
	signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).Return(domainidentity.Resolved{User: domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-0000000000a3")}}, nil)

	sessionRepository := NewSessionRepositoryMock(t)
	sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).Return(domainsession.Session{}, assert.AnError)

	service := NewLocalBypassService(signInRepository, sessionRepository, time.Hour)

	_, err := service.CreateSession(context.Background())

	require.ErrorIs(t, err, assert.AnError)
}
