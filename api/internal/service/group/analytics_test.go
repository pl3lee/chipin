package group

import (
	"context"
	"errors"
	"github.com/google/uuid"
	"testing"
	"time"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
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

func (r *analyticsRecorderMock) expectRecordEvent(distinctID string, event domainanalytics.Event) {
	r.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, distinctID, event, "", domainanalytics.EventProperties{}).Once()
}

func newAnalyticsTestService(t *testing.T, recorder *analyticsRecorderMock) (*GroupServiceImpl, *GroupRepositoryMock) {
	t.Helper()

	groupRepo := NewGroupRepositoryMock(t)
	service := NewGroupService(groupRepo, NewPersonRepositoryMock(t), NewBalanceCheckerMock(t), recorder, blockCheckerFunc(func(context.Context, uuid.UUID, uuid.UUID) (bool, error) { return false, nil }))
	service.now = func() time.Time { return now }

	return service, groupRepo
}

func TestAcceptInviteRecordsInviteAcceptedAndGroupJoinedOnce(t *testing.T) {
	t.Parallel()

	recorder := newAnalyticsRecorderMock(t)
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend()), nil)
	groupRepo.EXPECT().Join(mock.Anything, mock.Anything).Return(groupWithMembers(friend(), me()), true, nil)
	recorder.expectRecordEvent(meID.String(), domainanalytics.EventInviteAccepted)
	recorder.expectRecordEvent(meID.String(), domainanalytics.EventGroupJoined)

	_, err := service.AcceptInvite(context.Background(), AcceptInviteInput{User: me(), Token: "token"})
	require.NoError(t, err)
}

func TestClaimPlaceholderRecordsInviteAcceptedAndGroupJoinedOnce(t *testing.T) {
	t.Parallel()

	recorder := newAnalyticsRecorderMock(t)
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend(), domainuser.User{ID: newPersonID, Name: "Grandma"}), nil)
	groupRepo.EXPECT().ClaimPlaceholder(mock.Anything, mock.Anything).Return(groupWithMembers(friend(), me()), nil)
	recorder.expectRecordEvent(meID.String(), domainanalytics.EventInviteAccepted)
	recorder.expectRecordEvent(meID.String(), domainanalytics.EventGroupJoined)

	_, err := service.AcceptInvite(context.Background(), AcceptInviteInput{User: me(), Token: "token", ClaimPersonID: newPersonID})
	require.NoError(t, err)
}

func TestRotateInviteRecordsInviteCreatedOnce(t *testing.T) {
	t.Parallel()

	recorder := newAnalyticsRecorderMock(t)
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)
	groupRepo.EXPECT().RotateInvite(mock.Anything, mock.Anything).Return(groupWithMembers(me()), nil)
	recorder.expectRecordEvent(meID.String(), domainanalytics.EventInviteCreated)

	_, err := service.RotateInvite(context.Background(), RotateInviteInput{UserID: meID, GroupID: groupID})
	require.NoError(t, err)
}

func TestFailedAcceptInviteRecordsNothing(t *testing.T) {
	t.Parallel()

	recorder := newAnalyticsRecorderMock(t)
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(domaingroup.Group{}, errors.New("database is down"))

	_, err := service.AcceptInvite(context.Background(), AcceptInviteInput{User: me(), Token: "token"})
	require.Error(t, err)
}

func TestCreateGroupRecordsInviteCreated(t *testing.T) {
	t.Parallel()

	recorder := newAnalyticsRecorderMock(t)
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().CreateGroup(mock.Anything, mock.Anything, false).Return(domaingroup.Group{ID: groupID, Kind: domaingroup.KindTrip}, nil)
	recorder.RecorderMock.EXPECT().GroupCreated(mock.Anything, meID.String(), domainanalytics.GroupCreatedProperties{Kind: "trip"}).Once()
	recorder.expectRecordEvent(meID.String(), domainanalytics.EventInviteCreated)

	_, err := service.CreateGroup(context.Background(), CreateGroupInput{User: me(), Name: "Lisbon trip", Kind: "trip", DefaultCurrency: "EUR"})
	require.NoError(t, err)
}

func TestAcceptInviteForExistingMemberRecordsNothing(t *testing.T) {
	t.Parallel()

	recorder := newAnalyticsRecorderMock(t)
	service, groupRepo := newAnalyticsTestService(t, recorder)
	groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend()), nil)
	groupRepo.EXPECT().Join(mock.Anything, mock.Anything).Return(groupWithMembers(friend(), me()), false, nil)

	_, err := service.AcceptInvite(context.Background(), AcceptInviteInput{User: me(), Token: "token"})
	require.NoError(t, err)
}
