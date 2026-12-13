package auth

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/uuid"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainidentity "github.com/pl3lee/chipin/api/internal/domain/identity"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type analyticsRecorderMock struct {
	*domainanalytics.RecorderMock
	*domainanalytics.ExtendedRecorderMock
}

func newAnalyticsRecorderMock(t *testing.T) *analyticsRecorderMock {
	t.Helper()
	return &analyticsRecorderMock{
		RecorderMock:         domainanalytics.NewRecorderMock(t),
		ExtendedRecorderMock: domainanalytics.NewExtendedRecorderMock(t),
	}
}

func TestLoginRecordsSignInCompletedOnlyOnSuccess(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000001")

	setup := func(t *testing.T, resolved domainidentity.Resolved, resolveErr error) (*AuthServiceImpl, *analyticsRecorderMock) {
		t.Helper()

		signInRepository := NewSignInIdentityRepositoryMock(t)
		sessionRepository := NewSessionRepositoryMock(t)
		recorder := newAnalyticsRecorderMock(t)
		if resolveErr != nil {
			signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).Return(domainidentity.Resolved{}, resolveErr)
		} else {
			signInRepository.EXPECT().ResolveSignIn(mock.Anything, mock.Anything).Return(resolved, nil)
			sessionRepository.EXPECT().CreateSession(mock.Anything, mock.Anything).RunAndReturn(func(_ context.Context, input domainsession.Session) (domainsession.Session, error) {
				return input, nil
			})
		}

		service := &AuthServiceImpl{
			signInRepository:  signInRepository,
			sessionRepository: sessionRepository,
			sessionTTL:        24 * time.Hour,
			analytics:         recorder,
			now:               func() time.Time { return now },
		}

		return service, recorder
	}

	input := LoginWithGoogleInput{GoogleSubject: "google-sub", Email: "billy@example.com", EmailVerified: true, Name: "Billy"}

	t.Run("returning person records sign_in_completed once and no signed_up", func(t *testing.T) {
		t.Parallel()

		service, recorder := setup(t, domainidentity.Resolved{User: domainuser.User{ID: userID, HasIdentity: true}}, nil)
		recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, userID.String(), domainanalytics.EventSignInCompleted, "", domainanalytics.EventProperties{Provider: "google"}).Once()

		_, err := service.LoginWithGoogle(ctx, input)
		require.NoError(t, err)
	})

	t.Run("new person records signed_up and sign_in_completed once each", func(t *testing.T) {
		t.Parallel()

		service, recorder := setup(t, domainidentity.Resolved{User: domainuser.User{ID: userID, HasIdentity: true}, NewPerson: true}, nil)
		recorder.RecorderMock.EXPECT().SignedUp(mock.Anything, userID.String(), domainanalytics.SignedUpProperties{Provider: "google"}).Once()
		recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, userID.String(), domainanalytics.EventSignInCompleted, "", domainanalytics.EventProperties{Provider: "google"}).Once()

		_, err := service.LoginWithGoogle(ctx, input)
		require.NoError(t, err)
	})

	t.Run("failed sign-in records nothing", func(t *testing.T) {
		t.Parallel()

		service, _ := setup(t, domainidentity.Resolved{}, errors.New("database is down"))

		_, err := service.LoginWithGoogle(ctx, input)
		require.Error(t, err)
	})
}
