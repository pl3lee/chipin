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

type authAnalyticsCall struct {
	distinctID string
	event      domainanalytics.Event
	properties domainanalytics.EventProperties
}

type fakeAuthRecorder struct {
	events   []authAnalyticsCall
	signedUp []domainanalytics.SignedUpProperties
}

func (r *fakeAuthRecorder) SignedUp(_ context.Context, _ string, properties domainanalytics.SignedUpProperties) {
	r.signedUp = append(r.signedUp, properties)
}
func (r *fakeAuthRecorder) GroupCreated(context.Context, string, domainanalytics.GroupCreatedProperties) {
}
func (r *fakeAuthRecorder) ExpenseAdded(context.Context, string, domainanalytics.ExpenseAddedProperties) {
}
func (r *fakeAuthRecorder) SettleUpRecorded(context.Context, string)                      {}
func (r *fakeAuthRecorder) CaptureException(context.Context, domainanalytics.ServerError) {}
func (r *fakeAuthRecorder) Close(context.Context) error                                   { return nil }
func (r *fakeAuthRecorder) RecordEvent(_ context.Context, distinctID string, event domainanalytics.Event, _ string, properties domainanalytics.EventProperties) {
	r.events = append(r.events, authAnalyticsCall{distinctID: distinctID, event: event, properties: properties})
}

func TestLoginRecordsSignInCompletedOnlyOnSuccess(t *testing.T) {
	t.Parallel()

	ctx := context.Background()
	now := time.Date(2026, 3, 28, 23, 0, 0, 0, time.UTC)
	userID := uuid.MustParse("0195df03-b401-7000-8000-000000000001")

	setup := func(t *testing.T, resolved domainidentity.Resolved, resolveErr error) (*AuthServiceImpl, *fakeAuthRecorder) {
		t.Helper()

		signInRepository := NewSignInIdentityRepositoryMock(t)
		sessionRepository := NewSessionRepositoryMock(t)
		recorder := &fakeAuthRecorder{}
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

		_, err := service.LoginWithGoogle(ctx, input)
		require.NoError(t, err)
		require.Empty(t, recorder.signedUp)
		require.Len(t, recorder.events, 1)
		require.Equal(t, domainanalytics.EventSignInCompleted, recorder.events[0].event)
		require.Equal(t, userID.String(), recorder.events[0].distinctID)
		require.Equal(t, "google", recorder.events[0].properties.Provider)
	})

	t.Run("new person records signed_up and sign_in_completed once each", func(t *testing.T) {
		t.Parallel()

		service, recorder := setup(t, domainidentity.Resolved{User: domainuser.User{ID: userID, HasIdentity: true}, NewPerson: true}, nil)

		_, err := service.LoginWithGoogle(ctx, input)
		require.NoError(t, err)
		require.Equal(t, []domainanalytics.SignedUpProperties{{Provider: "google"}}, recorder.signedUp)
		require.Len(t, recorder.events, 1)
		require.Equal(t, domainanalytics.EventSignInCompleted, recorder.events[0].event)
	})

	t.Run("failed sign-in records nothing", func(t *testing.T) {
		t.Parallel()

		service, recorder := setup(t, domainidentity.Resolved{}, errors.New("database is down"))

		_, err := service.LoginWithGoogle(ctx, input)
		require.Error(t, err)
		require.Empty(t, recorder.signedUp)
		require.Empty(t, recorder.events)
	})
}
