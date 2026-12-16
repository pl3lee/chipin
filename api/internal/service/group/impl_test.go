package group

import (
	"context"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	ctx         = context.Background()
	now         = time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC)
	meID        = uuid.MustParse("0195df03-b401-7000-8000-00000000c001")
	friendID    = uuid.MustParse("0195df03-b401-7000-8000-00000000c002")
	groupID     = uuid.MustParse("0195df03-b401-7000-8000-00000000c003")
	newPersonID = uuid.MustParse("0195df03-b401-7000-8000-00000000c004")
)

func newTestService(t *testing.T) (*GroupServiceImpl, *GroupRepositoryMock, *PersonRepositoryMock, *BalanceCheckerMock) {
	t.Helper()

	service, groupRepo, personRepo, balanceChecker, _ := newTestServiceWithRecorder(t)

	return service, groupRepo, personRepo, balanceChecker
}

func newTestServiceWithRecorder(t *testing.T) (*GroupServiceImpl, *GroupRepositoryMock, *PersonRepositoryMock, *BalanceCheckerMock, *domainanalytics.RecorderMock) {
	t.Helper()

	groupRepo := NewGroupRepositoryMock(t)
	personRepo := NewPersonRepositoryMock(t)
	balanceChecker := NewBalanceCheckerMock(t)
	recorder := domainanalytics.NewRecorderMock(t)
	service := NewGroupService(groupRepo, personRepo, balanceChecker, recorder, blockCheckerFunc(func(context.Context, uuid.UUID, uuid.UUID) (bool, error) { return false, nil }))
	service.now = func() time.Time { return now }
	service.newID = func() (uuid.UUID, error) { return newPersonID, nil }

	return service, groupRepo, personRepo, balanceChecker, recorder
}

func me() domainuser.User {
	return domainuser.User{ID: meID, Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}
}

func friend() domainuser.User {
	return domainuser.User{ID: friendID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
}

func TestGroupServiceCreateGroup(t *testing.T) {
	t.Parallel()

	service, groupRepo, personRepo, _, recorder := newTestServiceWithRecorder(t)
	recorder.EXPECT().GroupCreated(mock.Anything, meID.String(), domainanalytics.GroupCreatedProperties{Kind: "trip"}).Once()
	ids := []uuid.UUID{newPersonID, groupID}
	service.newID = func() (uuid.UUID, error) {
		next := ids[0]
		ids = ids[1:]

		return next, nil
	}
	personRepo.EXPECT().GetPerson(mock.Anything, friendID).Return(friend(), nil)
	personRepo.EXPECT().FindPersonByEmail(mock.Anything, "grandma@example.com").Return(domainuser.User{}, domainuser.ErrUserNotFound)
	personRepo.EXPECT().CreatePerson(mock.Anything, mock.MatchedBy(func(person domainuser.User) bool {
		return person.ID == newPersonID && person.Name == "Grandma" && person.Email == "grandma@example.com" && person.CreatedByUserID == meID
	})).RunAndReturn(func(_ context.Context, person domainuser.User) (domainuser.User, error) {
		return person, nil
	})
	groupRepo.EXPECT().CreateGroup(mock.Anything, mock.MatchedBy(func(group domaingroup.Group) bool {
		return group.Name == "Lisbon trip" &&
			group.Kind == domaingroup.KindTrip &&
			group.DefaultCurrency == "EUR" &&
			group.SimplifyDebts &&
			group.InviteToken != "" &&
			group.CreatedByUserID == meID &&
			group.CreatedAt.Equal(now) &&
			cmp.Equal([]uuid.UUID{meID, friendID, newPersonID}, group.MemberIDs())
	}), false).RunAndReturn(func(_ context.Context, group domaingroup.Group, _ bool) (domaingroup.Group, error) {
		return group, nil
	})

	result, err := service.CreateGroup(ctx, CreateGroupInput{
		User:            me(),
		Name:            " Lisbon trip ",
		Kind:            "trip",
		DefaultCurrency: "eur",
		Members: []MemberSpec{
			{PersonID: friendID},
			{PersonID: friendID},
			{Name: "Grandma", Email: "grandma@example.com"},
		},
	})
	require.NoError(t, err)
	require.Equal(t, "Lisbon trip", result.Group.Name)
	require.Len(t, result.Group.Members, 3)
}

func TestGroupServiceCreateGroupRejectsInvalidInput(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		input     CreateGroupInput
		assertion func(*testing.T, error)
	}{
		{
			name:  "blank name",
			input: CreateGroupInput{User: me(), Name: " ", DefaultCurrency: "USD"},
			assertion: func(t *testing.T, err error) {
				require.ErrorIs(t, err, domaingroup.ErrInvalidName)
			},
		},
		{
			name:  "invalid kind",
			input: CreateGroupInput{User: me(), Name: "Flat", Kind: "castle", DefaultCurrency: "USD"},
			assertion: func(t *testing.T, err error) {
				require.ErrorIs(t, err, domaingroup.ErrInvalidKind)
			},
		},
		{
			name:  "invalid currency",
			input: CreateGroupInput{User: me(), Name: "Flat", DefaultCurrency: "dollars"},
			assertion: func(t *testing.T, err error) {
				require.ErrorIs(t, err, domaingroup.ErrInvalidCurrency)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service, _, _, _ := newTestService(t)
			_, err := service.CreateGroup(ctx, tt.input)
			tt.assertion(t, err)
		})
	}
}

func TestGroupServiceGetAndUpdateRequireMembership(t *testing.T) {
	t.Parallel()

	outsider := groupWithMembers(friend())
	service, groupRepo, _, _ := newTestService(t)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(outsider, nil).Twice()

	_, err := service.GetGroup(ctx, GetGroupInput{UserID: meID, GroupID: groupID})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)

	_, err = service.UpdateGroup(ctx, UpdateGroupInput{UserID: meID, GroupID: groupID, Name: stringPtr("Renamed")})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}

func TestGroupServiceUpdateGroup(t *testing.T) {
	t.Parallel()

	service, groupRepo, _, _ := newTestService(t)
	current := groupWithMembers(me(), friend())
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(current, nil)
	groupRepo.EXPECT().UpdateGroup(mock.Anything, mock.MatchedBy(func(update domaingroup.Update) bool {
		return update.Name == "Renamed" &&
			update.DefaultCurrency == "GBP" &&
			!update.SimplifyDebts &&
			cmp.Equal([]string{"name", "default_currency", "simplify_debts", "default_weights"}, update.ChangedFields) &&
			update.DefaultWeights != nil &&
			cmp.Equal([]domaingroup.MemberWeight{
				{PersonID: meID, Weight: 2},
				{PersonID: friendID, Weight: 1},
			}, *update.DefaultWeights)
	})).RunAndReturn(func(_ context.Context, update domaingroup.Update) (domaingroup.Group, error) {
		updated := current
		updated.Name = update.Name
		updated.DefaultCurrency = "GBP"
		updated.SimplifyDebts = false

		return updated, nil
	})

	result, err := service.UpdateGroup(ctx, UpdateGroupInput{
		UserID:          meID,
		GroupID:         groupID,
		Name:            stringPtr("Renamed"),
		DefaultCurrency: stringPtr("gbp"),
		SimplifyDebts:   boolPtr(false),
		DefaultWeights: &[]domaingroup.MemberWeight{
			{PersonID: meID, Weight: 2},
			{PersonID: friendID, Weight: 1},
		},
	})
	require.NoError(t, err)
	require.Equal(t, "Renamed", result.Group.Name)
	require.Equal(t, "GBP", string(result.Group.DefaultCurrency))
}

func TestGroupServiceUpdateGroupRejectsUnknownWeightMember(t *testing.T) {
	t.Parallel()

	service, groupRepo, _, _ := newTestService(t)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)

	_, err := service.UpdateGroup(ctx, UpdateGroupInput{
		UserID:  meID,
		GroupID: groupID,
		DefaultWeights: &[]domaingroup.MemberWeight{
			{PersonID: friendID, Weight: 1},
		},
	})
	require.ErrorIs(t, err, domaingroup.ErrInvalidMember)
}

func TestGroupServiceUpdateGroupRejectsIncompleteDefaultWeights(t *testing.T) {
	t.Parallel()

	service, groupRepo, _, _ := newTestService(t)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)

	_, err := service.UpdateGroup(ctx, UpdateGroupInput{
		UserID:  meID,
		GroupID: groupID,
		DefaultWeights: &[]domaingroup.MemberWeight{
			{PersonID: meID, Weight: 2},
		},
	})
	require.ErrorIs(t, err, domaingroup.ErrInvalidMember)
	var missingErr *MissingDefaultWeightMembersError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, []string{"Sam Chen"}, missingErr.Names)
	require.Equal(t, "default_weights must include every current member: missing Sam Chen", missingErr.Error())
}

func TestGroupServiceUpdateGroupDefaultWeightsSkipsDeletedMember(t *testing.T) {
	t.Parallel()

	deleted := friend()
	deleted.ID = newPersonID
	deleted.Name = "Deleted user"
	deleted.DeletedAt = now
	service, groupRepo, _, _ := newTestService(t)
	current := groupWithMembers(me(), friend(), deleted)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(current, nil)
	groupRepo.EXPECT().UpdateGroup(mock.Anything, mock.MatchedBy(func(update domaingroup.Update) bool {
		return update.DefaultWeights != nil && cmp.Equal([]domaingroup.MemberWeight{
			{PersonID: meID, Weight: 2},
			{PersonID: friendID, Weight: 3},
		}, *update.DefaultWeights)
	})).Return(current, nil)

	_, err := service.UpdateGroup(ctx, UpdateGroupInput{
		UserID:  meID,
		GroupID: groupID,
		DefaultWeights: &[]domaingroup.MemberWeight{
			{PersonID: meID, Weight: 2},
			{PersonID: friendID, Weight: 3},
		},
	})
	require.NoError(t, err)
}

func TestGroupServiceUpdateGroupDefaultWeightsNamesOnlyLiveMembers(t *testing.T) {
	t.Parallel()

	deleted := friend()
	deleted.ID = newPersonID
	deleted.Name = "Deleted user"
	deleted.DeletedAt = now
	service, groupRepo, _, _ := newTestService(t)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend(), deleted), nil)

	_, err := service.UpdateGroup(ctx, UpdateGroupInput{
		UserID:  meID,
		GroupID: groupID,
		DefaultWeights: &[]domaingroup.MemberWeight{
			{PersonID: meID, Weight: 2},
		},
	})
	require.ErrorIs(t, err, domaingroup.ErrInvalidMember)
	var missingErr *MissingDefaultWeightMembersError
	require.ErrorAs(t, err, &missingErr)
	require.Equal(t, []string{"Sam Chen"}, missingErr.Names)
}

func TestGroupServiceUpdateGroupClearsDefaultWeights(t *testing.T) {
	t.Parallel()

	service, groupRepo, _, _ := newTestService(t)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)
	groupRepo.EXPECT().UpdateGroup(mock.Anything, mock.MatchedBy(func(update domaingroup.Update) bool {
		return update.DefaultWeights != nil &&
			len(*update.DefaultWeights) == 0 &&
			cmp.Equal([]string{"default_weights"}, update.ChangedFields)
	})).RunAndReturn(func(_ context.Context, update domaingroup.Update) (domaingroup.Group, error) {
		return groupWithMembers(me(), friend()), nil
	})

	_, err := service.UpdateGroup(ctx, UpdateGroupInput{
		UserID:         meID,
		GroupID:        groupID,
		DefaultWeights: &[]domaingroup.MemberWeight{},
	})
	require.NoError(t, err)
}

func TestGroupServiceDeleteGroup(t *testing.T) {
	t.Parallel()

	t.Run("unsettled group is kept", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		group := groupWithMembers(me())
		group.ArchivedAt = &now
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(group, nil)
		balanceChecker.EXPECT().IsGroupSettled(mock.Anything, groupID).Return(false, nil)

		require.ErrorIs(t, service.DeleteGroup(ctx, DeleteGroupInput{UserID: meID, GroupID: groupID}), domaingroup.ErrBalanceNotSettled)
	})

	t.Run("settled group is deleted", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		group := groupWithMembers(me())
		group.ArchivedAt = &now
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(group, nil)
		balanceChecker.EXPECT().IsGroupSettled(mock.Anything, groupID).Return(true, nil)
		groupRepo.EXPECT().DeleteArchivedGroup(mock.Anything, groupID).Return(nil)

		require.NoError(t, service.DeleteGroup(ctx, DeleteGroupInput{UserID: meID, GroupID: groupID}))
	})

	t.Run("active group is kept", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)

		require.ErrorIs(t, service.DeleteGroup(ctx, DeleteGroupInput{UserID: meID, GroupID: groupID}), domaingroup.ErrGroupNotArchived)
	})
}

func TestGroupServiceRemoveMember(t *testing.T) {
	t.Parallel()

	t.Run("member must exist", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)

		require.ErrorIs(t, service.RemoveMember(ctx, RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID}), domaingroup.ErrMemberNotFound)
	})

	t.Run("unsettled member is named with the amount they owe", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)
		balanceChecker.EXPECT().IsGroupMemberSettled(mock.Anything, groupID, friendID).Return(false, nil)
		balanceChecker.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: groupID, ViewerID: meID}).Return(balanceservice.GroupBalancesOutput{
			Members: []balanceservice.MemberBalances{
				{Person: me(), Balances: []money.Money{{Currency: "USD", AmountMinor: 333}}},
				{Person: friend(), Balances: []money.Money{{Currency: "EUR", AmountMinor: -100}, {Currency: "USD", AmountMinor: -333}}},
			},
		}, nil)

		err := service.RemoveMember(ctx, RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID})
		require.ErrorIs(t, err, domaingroup.ErrBalanceNotSettled)
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "Sam Chen still has a balance in this group (owes USD 3.33). Settle up before removing them.", balanceErr.Detail)
	})

	t.Run("unsettled member who is owed is named with the amount", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)
		balanceChecker.EXPECT().IsGroupMemberSettled(mock.Anything, groupID, friendID).Return(false, nil)
		balanceChecker.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: groupID, ViewerID: meID}).Return(balanceservice.GroupBalancesOutput{
			Members: []balanceservice.MemberBalances{
				{Person: friend(), Balances: []money.Money{{Currency: "USD", AmountMinor: 1250}}},
			},
		}, nil)

		err := service.RemoveMember(ctx, RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID})
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "Sam Chen still has a balance in this group (is owed USD 12.50). Settle up before removing them.", balanceErr.Detail)
	})

	t.Run("unsettled member with a lowercase name is capitalised", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		lower := friend()
		lower.Name = "sam chen"
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), lower), nil)
		balanceChecker.EXPECT().IsGroupMemberSettled(mock.Anything, groupID, friendID).Return(false, nil)
		balanceChecker.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: groupID, ViewerID: meID}).Return(balanceservice.GroupBalancesOutput{
			Members: []balanceservice.MemberBalances{
				{Person: lower, Balances: []money.Money{{Currency: "USD", AmountMinor: -333}}},
			},
		}, nil)

		err := service.RemoveMember(ctx, RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID})
		require.ErrorIs(t, err, domaingroup.ErrBalanceNotSettled)
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "Sam chen still has a balance in this group (owes USD 3.33). Settle up before removing them.", balanceErr.Detail)
	})

	t.Run("leaving member sees their own balance", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)
		balanceChecker.EXPECT().IsGroupMemberSettled(mock.Anything, groupID, meID).Return(false, nil)
		balanceChecker.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: groupID, ViewerID: meID}).Return(balanceservice.GroupBalancesOutput{
			Members: []balanceservice.MemberBalances{
				{Person: me(), Balances: []money.Money{{Currency: "USD", AmountMinor: -500}}},
			},
		}, nil)

		err := service.RemoveMember(ctx, RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: meID})
		require.ErrorIs(t, err, domaingroup.ErrBalanceNotSettled)
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "You still have a balance in this group (you owe USD 5.00). Settle up before leaving.", balanceErr.Detail)
	})

	t.Run("settled member is removed with their name", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, balanceChecker := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)
		balanceChecker.EXPECT().IsGroupMemberSettled(mock.Anything, groupID, friendID).Return(true, nil)
		groupRepo.EXPECT().RemoveMember(mock.Anything, mock.MatchedBy(func(input domaingroup.MemberRemove) bool {
			return input.GroupID == groupID && input.Person.ID == friendID && input.Person.Name == "Sam Chen" && input.RemovedAt.Equal(now)
		})).Return(groupWithMembers(me()), nil)

		require.NoError(t, service.RemoveMember(ctx, RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID}))
	})
}

func TestGroupServiceAddMember(t *testing.T) {
	t.Parallel()
	t.Run("blocked person cannot be added", func(t *testing.T) {
		service, groupRepo, personRepo, _ := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)
		personRepo.EXPECT().GetPerson(mock.Anything, friendID).Return(friend(), nil)
		service.blockChecker = blockCheckerFunc(func(context.Context, uuid.UUID, uuid.UUID) (bool, error) { return true, nil })
		_, err := service.AddMember(ctx, AddMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID})
		require.ErrorIs(t, err, domainblock.ErrPersonBlocked)
	})

	t.Run("existing member is rejected", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me(), friend()), nil)

		_, err := service.AddMember(ctx, AddMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID})
		require.ErrorIs(t, err, domaingroup.ErrAlreadyMember)
	})

	t.Run("new person becomes a placeholder member", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, personRepo, _ := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)
		personRepo.EXPECT().CreatePerson(mock.Anything, mock.MatchedBy(func(person domainuser.User) bool {
			return person.Name == "Grandma" && person.ID == newPersonID
		})).RunAndReturn(func(_ context.Context, person domainuser.User) (domainuser.User, error) {
			return person, nil
		})
		groupRepo.EXPECT().AddMember(mock.Anything, mock.MatchedBy(func(input domaingroup.MemberAdd) bool {
			return input.Person.ID == newPersonID && input.JoinedAt.Equal(now)
		})).Return(groupWithMembers(me(), domainuser.User{ID: newPersonID, Name: "Grandma"}), nil)

		out, err := service.AddMember(ctx, AddMemberInput{UserID: meID, GroupID: groupID, Name: "Grandma"})
		require.NoError(t, err)
		require.Equal(t, newPersonID, out.Member.User.ID)
		require.Equal(t, "Grandma", out.Member.User.Name)
	})

	t.Run("invalid placeholder name fails", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)

		_, err := service.AddMember(ctx, AddMemberInput{UserID: meID, GroupID: groupID, Name: " "})
		require.ErrorIs(t, err, domainperson.ErrInvalidName)
	})
}

type blockCheckerFunc func(context.Context, uuid.UUID, uuid.UUID) (bool, error)

func (f blockCheckerFunc) IsBlocked(ctx context.Context, a, b uuid.UUID) (bool, error) {
	return f(ctx, a, b)
}

func TestGroupServiceAcceptInvite(t *testing.T) {
	t.Parallel()

	t.Run("join adds the caller", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend()), nil)
		groupRepo.EXPECT().Join(mock.Anything, mock.MatchedBy(func(input domaingroup.Join) bool {
			return input.GroupID == groupID && input.Person.ID == meID && input.JoinedAt.Equal(now)
		})).Return(groupWithMembers(friend(), me()), true, nil)

		out, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token"})
		require.NoError(t, err)
		require.Len(t, out.Group.Members, 2)
	})

	t.Run("claim passes the placeholder to the repository", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend(), domainuser.User{ID: newPersonID, Name: "Grandma"}), nil)
		groupRepo.EXPECT().ClaimPlaceholder(mock.Anything, mock.MatchedBy(func(input domaingroup.Claim) bool {
			return input.GroupID == groupID && input.ClaimerID == meID && input.PlaceholderID == newPersonID
		})).Return(groupWithMembers(friend(), me()), nil)

		out, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token", ClaimPersonID: newPersonID})
		require.NoError(t, err)
		require.Len(t, out.Group.Members, 2)
	})

	t.Run("claiming yourself is rejected", func(t *testing.T) {
		t.Parallel()

		service, groupRepo, _, _ := newTestService(t)
		groupRepo.EXPECT().GetGroupByInviteToken(mock.Anything, "token").Return(groupWithMembers(friend()), nil)

		_, err := service.AcceptInvite(ctx, AcceptInviteInput{User: me(), Token: "token", ClaimPersonID: meID})
		require.ErrorIs(t, err, domaingroup.ErrClaimAlreadyMember)
	})
}

func TestGroupServiceArchiveAndRotate(t *testing.T) {
	t.Parallel()

	service, groupRepo, _, _ := newTestService(t)
	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)
	groupRepo.EXPECT().SetArchived(mock.Anything, mock.MatchedBy(func(update domaingroup.ArchiveUpdate) bool {
		return update.ArchivedAt != nil && update.ArchivedAt.Equal(now)
	})).Return(groupWithMembers(me()), nil)
	_, err := service.SetArchived(ctx, SetArchivedInput{UserID: meID, GroupID: groupID, Archived: true})
	require.NoError(t, err)

	groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(groupWithMembers(me()), nil)
	groupRepo.EXPECT().RotateInvite(mock.Anything, mock.MatchedBy(func(update domaingroup.RotateInvite) bool {
		return update.InviteToken != "" && update.GroupID == groupID
	})).Return(groupWithMembers(me()), nil)
	_, err = service.RotateInvite(ctx, RotateInviteInput{UserID: meID, GroupID: groupID})
	require.NoError(t, err)
}

func groupWithMembers(people ...domainuser.User) domaingroup.Group {
	members := make([]domaingroup.Member, 0, len(people))
	for _, person := range people {
		members = append(members, domaingroup.Member{User: person})
	}

	return domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome,
		DefaultCurrency: "USD", InviteToken: "token", Members: members,
	}
}

func stringPtr(value string) *string {
	return &value
}

func boolPtr(value bool) *bool {
	return &value
}

func TestGroupServiceCreateGroupDefaultsCurrencyToUsers(t *testing.T) {
	t.Parallel()

	service, groupRepo, _, _, recorder := newTestServiceWithRecorder(t)
	recorder.EXPECT().GroupCreated(mock.Anything, meID.String(), domainanalytics.GroupCreatedProperties{Kind: "other"}).Once()
	user := me()
	user.DefaultCurrency = "eur"
	groupRepo.EXPECT().CreateGroup(mock.Anything, mock.MatchedBy(func(group domaingroup.Group) bool {
		return group.DefaultCurrency == "EUR" && cmp.Equal([]uuid.UUID{meID}, group.MemberIDs())
	}), false).RunAndReturn(func(_ context.Context, group domaingroup.Group, _ bool) (domaingroup.Group, error) {
		return group, nil
	})

	result, err := service.CreateGroup(ctx, CreateGroupInput{User: user, Name: "Flat"})
	require.NoError(t, err)
	require.Equal(t, "EUR", string(result.Group.DefaultCurrency))
}
