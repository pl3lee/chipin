package auth

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
	"golang.org/x/crypto/bcrypt"
)

const (
	reviewEmail    = "review@example.com"
	reviewPassword = "correct horse battery staple"
)

func reviewAccount(t *testing.T) ReviewAccount {
	t.Helper()

	hash, err := bcrypt.GenerateFromPassword([]byte(reviewPassword), 12)
	require.NoError(t, err)

	return ReviewAccount{Email: reviewEmail, PasswordHash: string(hash)}
}

func newReviewService(t *testing.T, account ReviewAccount) (*ReviewSignInServiceImpl, *SignInIdentityRepositoryMock, *UserRepositoryMock, *SessionRepositoryMock, *ReviewAttemptLimiterMock) {
	t.Helper()

	signInRepository := NewSignInIdentityRepositoryMock(t)
	userRepository := NewUserRepositoryMock(t)
	sessionRepository := NewSessionRepositoryMock(t)
	limiter := NewReviewAttemptLimiterMock(t)
	service := NewReviewSignInService(account, limiter, userRepository, signInRepository, sessionRepository, time.Hour)
	service.now = func() time.Time { return time.Date(2026, 4, 1, 12, 0, 0, 0, time.UTC) }

	return service, signInRepository, userRepository, sessionRepository, limiter
}

func expectReservedAttempt(limiter *ReviewAttemptLimiterMock) {
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(true, nil)
}

func TestReviewSignInServiceLoginRefusesBadCredentials(t *testing.T) {
	t.Parallel()

	person := domainuser.User{ID: uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001"), HasIdentity: true, Email: reviewEmail}

	tests := []struct {
		name  string
		input ReviewSignInInput
		setup func(*SignInIdentityRepositoryMock, *UserRepositoryMock)
	}{
		{
			name:  "wrong email",
			input: ReviewSignInInput{Email: "someone@example.com", Password: reviewPassword},
			setup: func(*SignInIdentityRepositoryMock, *UserRepositoryMock) {},
		},
		{
			name:  "wrong password",
			input: ReviewSignInInput{Email: reviewEmail, Password: "not the password"},
			setup: func(*SignInIdentityRepositoryMock, *UserRepositoryMock) {},
		},
		{
			name:  "no review person",
			input: ReviewSignInInput{Email: reviewEmail, Password: reviewPassword},
			setup: func(signIn *SignInIdentityRepositoryMock, _ *UserRepositoryMock) {
				signIn.EXPECT().GetUserByIdentity(mock.Anything, domainidentity.Identity{
					Provider: domainidentity.ProviderReview,
					Subject:  domainidentity.ReviewSubject,
				}).Return(domainuser.User{}, domainuser.ErrUserNotFound)
			},
		},
		{
			name:  "address owned by another person",
			input: ReviewSignInInput{Email: reviewEmail, Password: reviewPassword},
			setup: func(signIn *SignInIdentityRepositoryMock, users *UserRepositoryMock) {
				signIn.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(person, nil)
				users.EXPECT().GetUserByEmail(mock.Anything, domainuser.User{Email: reviewEmail}).Return(
					domainuser.User{ID: uuid.MustParse("019d37b7-0002-7aaa-8aaa-000000000002"), HasIdentity: true, Email: reviewEmail},
					nil,
				)
			},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			service, signIn, users, _, limiter := newReviewService(t, reviewAccount(t))
			expectReservedAttempt(limiter)
			test.setup(signIn, users)

			_, err := service.Login(context.Background(), test.input)
			require.ErrorIs(t, err, ErrReviewSignInInvalidCredentials)
		})
	}
}

func TestReviewSignInServiceLoginSignsInTheReviewPerson(t *testing.T) {
	t.Parallel()

	person := domainuser.User{ID: uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001"), HasIdentity: true, Email: reviewEmail}
	service, signIn, users, sessions, limiter := newReviewService(t, reviewAccount(t))
	expectReservedAttempt(limiter)
	limiter.EXPECT().Release(mock.Anything, reviewAttemptKey).Return(nil)
	signIn.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(person, nil)
	users.EXPECT().GetUserByEmail(mock.Anything, domainuser.User{Email: reviewEmail}).Return(person, nil)
	sessions.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
		return input, nil
	})

	out, err := service.Login(context.Background(), ReviewSignInInput{Email: "  Review@Example.COM ", Password: reviewPassword})
	require.NoError(t, err)
	require.Equal(t, person, out.User)
	require.NotEmpty(t, out.SessionToken)
	require.Equal(t, person.ID, out.Session.UserID)
}

func TestReviewSignInServiceLoginRefusesAPasswordLongerThanBcryptReads(t *testing.T) {
	t.Parallel()

	longPassword := strings.Repeat("a", maxPasswordBytes) + " and then some"
	hash, err := bcrypt.GenerateFromPassword([]byte(longPassword[:maxPasswordBytes]), 12)
	require.NoError(t, err)

	service, _, _, _, limiter := newReviewService(t, ReviewAccount{Email: reviewEmail, PasswordHash: string(hash)})
	expectReservedAttempt(limiter)

	_, err = service.Login(context.Background(), ReviewSignInInput{Email: reviewEmail, Password: longPassword})
	require.ErrorIs(t, err, ErrReviewSignInInvalidCredentials)
}

func TestReviewSignInServiceLoginRefusesWhileTheWindowIsSpent(t *testing.T) {
	t.Parallel()

	service, _, _, _, limiter := newReviewService(t, reviewAccount(t))
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(false, nil)

	_, err := service.Login(context.Background(), ReviewSignInInput{Email: reviewEmail, Password: reviewPassword})
	require.ErrorIs(t, err, ErrReviewSignInRateLimited)
}

func TestReviewSignInServiceLoginRefusesWhenTheCounterIsUnavailable(t *testing.T) {
	t.Parallel()

	service, _, _, _, limiter := newReviewService(t, reviewAccount(t))
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(false, errors.New("redis down"))

	_, err := service.Login(context.Background(), ReviewSignInInput{Email: reviewEmail, Password: reviewPassword})
	require.Error(t, err)
	require.NotErrorIs(t, err, ErrReviewSignInInvalidCredentials)
	require.NotErrorIs(t, err, ErrReviewSignInRateLimited)
}

func TestReviewSignInServiceLoginRefusesWhenTheSlotCannotBeGivenBack(t *testing.T) {
	t.Parallel()

	person := domainuser.User{ID: uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001"), HasIdentity: true, Email: reviewEmail}
	service, signIn, users, sessions, limiter := newReviewService(t, reviewAccount(t))
	expectReservedAttempt(limiter)
	limiter.EXPECT().Release(mock.Anything, reviewAttemptKey).Return(errors.New("redis down"))
	signIn.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(person, nil)
	users.EXPECT().GetUserByEmail(mock.Anything, mock.Anything).Return(person, nil)
	sessions.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
		return input, nil
	})

	_, err := service.Login(context.Background(), ReviewSignInInput{Email: reviewEmail, Password: reviewPassword})
	require.Error(t, err)
}
