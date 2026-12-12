package group

import (
	"context"
	"errors"
	"testing"
	"time"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type fakeAnalyticsRecorder struct {
	events []analyticsEventCall
}

type analyticsEventCall struct {
	distinctID string
	event      domainanalytics.Event
	platform   string
}

func (r *fakeAnalyticsRecorder) SignedUp(context.Context, string, domainanalytics.SignedUpProperties) {
}
func (r *fakeAnalyticsRecorder) GroupCreated(context.Context, string, domainanalytics.GroupCreatedProperties) {
}
func (r *fakeAnalyticsRecorder) ExpenseAdded(context.Context, string, domainanalytics.ExpenseAddedProperties) {
}
func (r *fakeAnalyticsRecorder) SettleUpRecorded(context.Context, string)                      {}
func (r *fakeAnalyticsRecorder) CaptureException(context.Context, domainanalytics.ServerError) {}
func (r *fakeAnalyticsRecorder) Close(context.Context) error                                   { return nil }
func (r *fakeAnalyticsRecorder) RecordEvent(_ context.Context, distinctID string, event domainanalytics.Event, platform string, _ domainanalytics.EventProperties) {
	r.events = append(r.events, analyticsEventCall{distinctID: distinctID, event: event, platform: platform})
}

func newAnalyticsTestService(t *testing.T, recorder *fakeAnalyticsRecorder) (*GroupServiceImpl, *GroupRepositoryMock) {
	t.Helper()

	groupRepo := NewGroupRepositoryMock(t)
	service := NewGroupService(groupRepo, NewPersonRepositoryMock(t), NewBalanceCheckerMock(t), recorder)
	service.now = func() time.Time { return now }

	return service, groupRepo
}

func TestAcceptInviteRecordsInviteAcceptedAndGroupJoinedOnce(t *testing.T) {
	t.Parallel()

	recorder := &fakeAnalyticsRecorder{}
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend()), nil)
	groupRepo.EXPECT().Join(mock.Anything, mock.Anything).Return(groupWithMembers(friend(), me()), true, nil)

	_, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token"})
	require.NoError(t, err)
	require.Equal(t, []analyticsEventCall{
		{distinctID: meID.String(), event: domainanalytics.EventInviteAccepted},
		{distinctID: meID.String(), event: domainanalytics.EventGroupJoined},
	}, recorder.events)
}

func TestClaimPlaceholderRecordsInviteAcceptedAndGroupJoinedOnce(t *testing.T) {
	t.Parallel()

	recorder := &fakeAnalyticsRecorder{}
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend(), domainuser.User{ID: newPersonID, Name: "Grandma"}), nil)
	groupRepo.EXPECT().ClaimPlaceholder(mock.Anything, mock.Anything).Return(groupWithMembers(friend(), me()), nil)

	_, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token", ClaimPersonID: newPersonID})
	require.NoError(t, err)
	require.Equal(t, []analyticsEventCall{
		{distinctID: meID.String(), event: domainanalytics.EventInviteAccepted},
		{distinctID: meID.String(), event: domainanalytics.EventGroupJoined},
	}, recorder.events)
}

func TestRotateInviteRecordsInviteCreatedOnce(t *testing.T) {
	t.Parallel()

	recorder := &fakeAnalyticsRecorder{}
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)
	groupRepo.EXPECT().RotateInvite(mock.Anything, mock.Anything).Return(groupWithMembers(me()), nil)

	_, err := service.RotateInvite(ctx, RotateInviteInput{UserID: meID, GroupID: groupID})
	require.NoError(t, err)
	require.Equal(t, []analyticsEventCall{{distinctID: meID.String(), event: domainanalytics.EventInviteCreated}}, recorder.events)
}

func TestFailedAcceptInviteRecordsNothing(t *testing.T) {
	t.Parallel()

	recorder := &fakeAnalyticsRecorder{}
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(domaingroup.Group{}, errors.New("database is down"))

	_, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token"})
	require.Error(t, err)
	require.Empty(t, recorder.events)
}

func TestCreateGroupRecordsInviteCreated(t *testing.T) {
	t.Parallel()

	recorder := &fakeAnalyticsRecorder{}
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().CreateGroup(mock.Anything, mock.Anything, false).Return(domaingroup.Group{ID: groupID, Kind: domaingroup.KindTrip}, nil)

	_, err := service.CreateGroup(ctx, CreateGroupInput{User: me(), Name: "Lisbon trip", Kind: "trip", DefaultCurrency: "EUR"})
	require.NoError(t, err)
	require.Equal(t, []analyticsEventCall{{distinctID: meID.String(), event: domainanalytics.EventInviteCreated}}, recorder.events)
}

func TestAcceptInviteForExistingMemberRecordsNothing(t *testing.T) {
	t.Parallel()

	recorder := &fakeAnalyticsRecorder{}
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend()), nil)
	groupRepo.EXPECT().Join(mock.Anything, mock.Anything).Return(groupWithMembers(friend(), me()), false, nil)

	_, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token"})
	require.NoError(t, err)
	require.Empty(t, recorder.events)
}
