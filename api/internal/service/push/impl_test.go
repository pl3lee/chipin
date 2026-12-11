package push

import (
	"context"
	"errors"
	"reflect"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	userID     = uuid.MustParse("019d37b8-9201-7aaa-8aaa-000000000001")
	activityID = uuid.MustParse("019d37b8-9202-7aaa-8aaa-000000000001")
	now        = time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC)
)

func decided() []domainpush.Push {
	return []domainpush.Push{{
		Decision: domainpush.Decision{
			UserID: userID,
			Title:  "Flat",
			Body:   "Sam Chen added Dinner. You owe 42.10 USD.",
			Path:   "/expense/019d37b8-9203-7aaa-8aaa-000000000001",
			Badge:  3,
			Sent:   []uuid.UUID{activityID},
		},
		Tokens: []domainpush.Token{"ExpoPushToken[one]"},
	}}
}

func delivered() []domainpush.Message {
	return []domainpush.Message{{
		Token: "ExpoPushToken[one]",
		Title: "Flat",
		Body:  "Sam Chen added Dinner. You owe 42.10 USD.",
		Badge: 3,
		Path:  "/expense/019d37b8-9203-7aaa-8aaa-000000000001",
	}}
}

func decidesWithDomainLogic() any {
	return mock.MatchedBy(func(decide domainpush.Decider) bool {
		return reflect.ValueOf(decide).Pointer() == reflect.ValueOf(domainpush.Decide).Pointer()
	})
}

func newService(repository PushRepository, gateway PushGateway) *PushServiceImpl {
	service := NewPushService(repository, gateway)
	service.now = func() time.Time { return now }

	return service
}

func TestDispatchSendsEveryDecidedPush(t *testing.T) {
	t.Parallel()

	repository := NewPushRepositoryMock(t)
	gateway := NewPushGatewayMock(t)
	repository.EXPECT().Dispatch(mock.Anything, now, decidesWithDomainLogic()).Return(decided(), nil)
	gateway.EXPECT().Send(mock.Anything, delivered()).Return(domainpush.Delivery{}, nil)

	newService(repository, gateway).dispatch(context.Background())
}

func TestDispatchDeletesTheTokensExpoNoLongerKnows(t *testing.T) {
	t.Parallel()

	repository := NewPushRepositoryMock(t)
	gateway := NewPushGatewayMock(t)
	repository.EXPECT().Dispatch(mock.Anything, now, decidesWithDomainLogic()).Return(decided(), nil)
	gateway.EXPECT().Send(mock.Anything, delivered()).Return(domainpush.Delivery{UnregisteredTokens: []domainpush.Token{"ExpoPushToken[one]"}}, nil)
	repository.EXPECT().DeleteDevices(mock.Anything, []domainpush.Token{"ExpoPushToken[one]"}).Return(nil)

	newService(repository, gateway).dispatch(context.Background())
}

func TestDispatchDropsAFailedSendWithoutRetrying(t *testing.T) {
	t.Parallel()

	repository := NewPushRepositoryMock(t)
	gateway := NewPushGatewayMock(t)
	repository.EXPECT().Dispatch(mock.Anything, now, decidesWithDomainLogic()).Return(decided(), nil)
	gateway.EXPECT().Send(mock.Anything, delivered()).Return(domainpush.Delivery{UnregisteredTokens: []domainpush.Token{"ExpoPushToken[one]"}}, errors.New("expo is down")).Once()
	repository.EXPECT().DeleteDevices(mock.Anything, []domainpush.Token{"ExpoPushToken[one]"}).Return(nil)

	newService(repository, gateway).dispatch(context.Background())
}

func TestDispatchSendsNothingWhenNoRowPushes(t *testing.T) {
	t.Parallel()

	repository := NewPushRepositoryMock(t)
	repository.EXPECT().Dispatch(mock.Anything, now, decidesWithDomainLogic()).Return(nil, nil)

	newService(repository, NewPushGatewayMock(t)).dispatch(context.Background())
}

func TestDispatchSurvivesARepositoryFailure(t *testing.T) {
	t.Parallel()

	repository := NewPushRepositoryMock(t)
	repository.EXPECT().Dispatch(mock.Anything, now, decidesWithDomainLogic()).Return(nil, errors.New("database is down"))

	newService(repository, NewPushGatewayMock(t)).dispatch(context.Background())
}

func TestRegisterDeviceStampsTheServiceClock(t *testing.T) {
	t.Parallel()

	repository := NewPushRepositoryMock(t)
	repository.EXPECT().UpsertDevice(mock.Anything, domainpush.Device{
		UserID:    userID,
		Token:     "ExpoPushToken[one]",
		Platform:  domainpush.PlatformIOS,
		CreatedAt: now,
		UpdatedAt: now,
	}).Return(nil)

	err := newService(repository, NewPushGatewayMock(t)).RegisterDevice(context.Background(), RegisterDeviceInput{
		UserID:   userID,
		Token:    "ExpoPushToken[one]",
		Platform: domainpush.PlatformIOS,
	})
	require.NoError(t, err)
}

func TestPreferencesAreReadAndPatchedThroughTheRepository(t *testing.T) {
	t.Parallel()

	off := false
	repository := NewPushRepositoryMock(t)
	repository.EXPECT().Preferences(mock.Anything, userID).Return(domainpush.Preferences{Expenses: true, Payments: true, Comments: true}, nil)
	repository.EXPECT().UpdatePreferences(mock.Anything, userID, domainpush.PreferencesPatch{Comments: &off}, now).Return(domainpush.Preferences{Expenses: true, Payments: true}, nil)
	service := newService(repository, NewPushGatewayMock(t))

	preferences, err := service.Preferences(context.Background(), PreferencesInput{UserID: userID})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainpush.Preferences{Expenses: true, Payments: true, Comments: true}, preferences))

	updated, err := service.UpdatePreferences(context.Background(), UpdatePreferencesInput{
		UserID: userID,
		Patch:  domainpush.PreferencesPatch{Comments: &off},
	})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(domainpush.Preferences{Expenses: true, Payments: true}, updated))
}
