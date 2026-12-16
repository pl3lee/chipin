package auth

import (
	"context"
	"testing"
	"time"

	"github.com/google/uuid"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainsignincode "github.com/pl3lee/chipin/api/internal/domain/signincode"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const reviewEmail = "review@example.com"

func reviewAccount() ReviewAccount { return ReviewAccount{Email: reviewEmail, Code: "123456"} }

func newReviewService(t *testing.T) (*ReviewSignInServiceImpl, *SignInIdentityRepositoryMock, *UserRepositoryMock, *SessionRepositoryMock, *ReviewAttemptLimiterMock) {
	t.Helper()
	signIn := NewSignInIdentityRepositoryMock(t)
	users := NewUserRepositoryMock(t)
	sessions := NewSessionRepositoryMock(t)
	limiter := NewReviewAttemptLimiterMock(t)
	service := NewReviewSignInService(reviewAccount(), limiter, users, signIn, sessions, time.Hour)
	service.now = func() time.Time { return time.Date(2026, 4, 1, 12, 0, 0, 0, time.UTC) }
	return service, signIn, users, sessions, limiter
}

func TestReviewSignInSignsInReviewIdentity(t *testing.T) {
	service, signIn, users, sessions, limiter := newReviewService(t)
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(true, nil)
	limiter.EXPECT().Release(mock.Anything, reviewAttemptKey).Return(nil)
	person := domainuser.User{ID: uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001"), HasIdentity: true, Email: reviewEmail}
	signIn.EXPECT().GetUserByIdentity(mock.Anything, domainidentity.Identity{Provider: domainidentity.ProviderReview, Subject: domainidentity.ReviewSubject}).Return(person, nil)
	users.EXPECT().GetUserByEmail(mock.Anything, domainuser.User{Email: reviewEmail}).Return(person, nil)
	sessions.EXPECT().CreateSession(mock.Anything, mock.MatchedBy(func(s domainsession.Session) bool { return s.UserID == person.ID })).RunAndReturn(func(_ context.Context, s domainsession.Session) (domainsession.Session, error) { return s, nil })
	out, err := service.SignIn(context.Background(), "123456")
	require.NoError(t, err)
	require.Equal(t, person.ID, out.User.ID)
	require.NotEmpty(t, out.SessionToken)
}

func TestReviewSignInWrongCodeReservesFailure(t *testing.T) {
	service, _, _, _, limiter := newReviewService(t)
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(true, nil).Once()
	_, err := service.SignIn(context.Background(), "000000")
	require.ErrorIs(t, err, domainsignincode.ErrInvalidCode)
}

func TestReviewSignInLimiterRefusal(t *testing.T) {
	service, _, _, _, limiter := newReviewService(t)
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(false, nil).Once()
	_, err := service.SignIn(context.Background(), "000000")
	require.ErrorIs(t, err, domainsignincode.ErrTooManyAttempts)
}

func TestReviewSignInRejectsAnotherAddressOwner(t *testing.T) {
	service, signIn, users, _, limiter := newReviewService(t)
	limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(true, nil)
	person := domainuser.User{ID: uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001"), HasIdentity: true}
	signIn.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(person, nil)
	users.EXPECT().GetUserByEmail(mock.Anything, domainuser.User{Email: reviewEmail}).Return(domainuser.User{ID: uuid.MustParse("019d37b7-0002-7aaa-8aaa-000000000002")}, nil)
	_, err := service.SignIn(context.Background(), "123456")
	require.ErrorIs(t, err, domainsignincode.ErrInvalidCode)
}

func TestReviewSignInNormalizesCodeSeparators(t *testing.T) {
	for _, code := range []string{"424 242", "424-242"} {
		t.Run(code, func(t *testing.T) {
			service, signIn, users, sessions, limiter := newReviewService(t)
			service.account.Code = "424242"
			limiter.EXPECT().Reserve(mock.Anything, reviewAttemptKey, int64(reviewAttemptLimit), reviewAttemptWindow).Return(true, nil)
			limiter.EXPECT().Release(mock.Anything, reviewAttemptKey).Return(nil)
			person := domainuser.User{ID: uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001"), HasIdentity: true, Email: reviewEmail}
			signIn.EXPECT().GetUserByIdentity(mock.Anything, mock.Anything).Return(person, nil)
			users.EXPECT().GetUserByEmail(mock.Anything, domainuser.User{Email: reviewEmail}).Return(person, nil)
			sessions.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, s domainsession.Session) (domainsession.Session, error) { return s, nil })
			_, err := service.SignIn(context.Background(), code)
			require.NoError(t, err)
		})
	}
}

func TestReviewSignInRecognizesConfiguredAddress(t *testing.T) {
	service, _, _, _, _ := newReviewService(t)
	require.True(t, service.IsReviewAddress(" Review@Example.COM "))
	service = NewReviewSignInService(ReviewAccount{}, nil, nil, nil, nil, 0)
	require.False(t, service.IsReviewAddress(reviewEmail))
}
