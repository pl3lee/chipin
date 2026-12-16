package people

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	ctx     = context.Background()
	now     = time.Date(2026, 11, 20, 12, 0, 0, 0, time.UTC)
	meID    = uuid.MustParse("0195df03-b401-7000-8000-00000000b001")
	otherID = uuid.MustParse("0195df03-b401-7000-8000-00000000b002")
)

func newTestService(t *testing.T) (*PeopleServiceImpl, *PersonRepositoryMock, *GroupRepositoryMock, *ActivityRecorderMock, *BalanceCheckerMock) {
	t.Helper()

	personRepo := NewPersonRepositoryMock(t)
	groupRepo := NewGroupRepositoryMock(t)
	activityRecorder := NewActivityRecorderMock(t)
	balanceChecker := NewBalanceCheckerMock(t)
	service := NewPeopleService(personRepo, groupRepo, activityRecorder, balanceChecker, blockCheckerFunc(func(context.Context, uuid.UUID, uuid.UUID) (bool, error) { return false, nil }))
	service.now = func() time.Time { return now }
	service.newID = func() (uuid.UUID, error) { return otherID, nil }

	return service, personRepo, groupRepo, activityRecorder, balanceChecker
}

func TestPeopleServiceSearch(t *testing.T) {
	t.Parallel()

	service, personRepo, _, _, _ := newTestService(t)
	friend := domainuser.User{ID: otherID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
	personRepo.EXPECT().SearchPeople(mock.Anything, meID, "sam").Return([]domainuser.User{friend}, nil)

	result, err := service.Search(ctx, SearchPeopleInput{UserID: meID, Query: "  sam  "})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(SearchPeopleOutput{People: []domainuser.User{friend}}, result))
}

func TestPeopleServiceListKnownPeople(t *testing.T) {
	t.Parallel()

	service, personRepo, _, _, _ := newTestService(t)
	friend := domainuser.User{ID: otherID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
	personRepo.EXPECT().ListKnownPeople(mock.Anything, meID).Return([]domainuser.User{friend}, nil)

	result, err := service.ListKnownPeople(ctx, ListKnownPeopleInput{UserID: meID})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(ListKnownPeopleOutput{People: []domainuser.User{friend}}, result))
}

func TestPeopleServiceAddFriend(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name      string
		input     AddFriendInput
		setup     func(*PersonRepositoryMock)
		assertion func(*testing.T, AddFriendOutput, error)
	}{
		{
			name:  "invalid name",
			input: AddFriendInput{UserID: meID, Name: "   "},
			assertion: func(t *testing.T, _ AddFriendOutput, err error) {
				require.ErrorIs(t, err, domainperson.ErrInvalidName)
			},
		},
		{
			name:  "invalid email",
			input: AddFriendInput{UserID: meID, Name: "Sam", Email: stringPtr("not-an-email")},
			assertion: func(t *testing.T, _ AddFriendOutput, err error) {
				require.ErrorIs(t, err, domainperson.ErrInvalidEmail)
			},
		},
		{
			name:  "existing person is befriended",
			input: AddFriendInput{UserID: meID, Name: "Sam Chen", Email: stringPtr("  Sam@Example.com ")},
			setup: func(repo *PersonRepositoryMock) {
				existing := domainuser.User{ID: otherID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true}
				repo.EXPECT().FindPersonByEmail(mock.Anything, "sam@example.com").Return(existing, nil)
				repo.EXPECT().AddFriend(mock.Anything, meID, otherID).Return(nil)
			},
			assertion: func(t *testing.T, out AddFriendOutput, err error) {
				require.NoError(t, err)
				require.Equal(t, otherID, out.Person.ID)
			},
		},
		{
			name:  "email of the caller is rejected",
			input: AddFriendInput{UserID: meID, Name: "Me", Email: stringPtr("me@example.com")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().FindPersonByEmail(mock.Anything, "me@example.com").Return(domainuser.User{ID: meID, Email: "me@example.com"}, nil)
			},
			assertion: func(t *testing.T, _ AddFriendOutput, err error) {
				require.ErrorIs(t, err, domainperson.ErrCannotFriendSelf)
			},
		},
		{
			name:  "new email becomes a placeholder friend",
			input: AddFriendInput{UserID: meID, Name: " Grandma ", Email: stringPtr("grandma@example.com")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().FindPersonByEmail(mock.Anything, "grandma@example.com").Return(domainuser.User{}, domainuser.ErrUserNotFound)
				repo.EXPECT().CreatePerson(mock.Anything, mock.MatchedBy(func(person domainuser.User) bool {
					return person.ID == otherID &&
						person.Name == "Grandma" &&
						person.Email == "grandma@example.com" &&
						person.CreatedByUserID == meID &&
						person.CreatedAt.Equal(now) &&
						person.UpdatedAt.Equal(now) &&
						person.IsPlaceholder()
				})).RunAndReturn(func(_ context.Context, person domainuser.User) (domainuser.User, error) {
					return person, nil
				})
				repo.EXPECT().AddFriend(mock.Anything, meID, otherID).Return(nil)
			},
			assertion: func(t *testing.T, out AddFriendOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, cmp.Diff(domainuser.User{
					ID: otherID, Name: "Grandma", Email: "grandma@example.com",
					DefaultCurrency: domainuser.DefaultCurrency, CreatedByUserID: meID,
					CreatedAt: now, UpdatedAt: now,
				}, out.Person))
			},
		},
		{
			name:  "name-only placeholder is created without an email",
			input: AddFriendInput{UserID: meID, Name: "Grandma"},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().CreatePerson(mock.Anything, mock.MatchedBy(func(person domainuser.User) bool {
					return person.Email == "" && person.Name == "Grandma"
				})).RunAndReturn(func(_ context.Context, person domainuser.User) (domainuser.User, error) {
					return person, nil
				})
				repo.EXPECT().AddFriend(mock.Anything, meID, otherID).Return(nil)
			},
			assertion: func(t *testing.T, out AddFriendOutput, err error) {
				require.NoError(t, err)
				require.Empty(t, out.Person.Email)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service, personRepo, _, _, _ := newTestService(t)
			if tt.setup != nil {
				tt.setup(personRepo)
			}
			out, err := service.AddFriend(ctx, tt.input)
			tt.assertion(t, out, err)
		})
	}
}

func TestPeopleServiceUpdatePerson(t *testing.T) {
	t.Parallel()

	placeholder := domainuser.User{ID: otherID, Name: "Grandma", CreatedByUserID: meID}

	tests := []struct {
		name      string
		input     UpdatePersonInput
		setup     func(*PersonRepositoryMock)
		assertion func(*testing.T, UpdatePersonOutput, error)
	}{
		{
			name:  "person not found",
			input: UpdatePersonInput{UserID: meID, PersonID: otherID, Name: stringPtr("Margaret")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().GetPerson(mock.Anything, otherID).Return(domainuser.User{}, domainuser.ErrUserNotFound)
			},
			assertion: func(t *testing.T, _ UpdatePersonOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrUserNotFound)
			},
		},
		{
			name:  "person I do not know is hidden",
			input: UpdatePersonInput{UserID: meID, PersonID: otherID, Name: stringPtr("Margaret")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().GetPerson(mock.Anything, otherID).Return(placeholder, nil)
				repo.EXPECT().IsKnownPerson(mock.Anything, meID, otherID).Return(false, nil)
			},
			assertion: func(t *testing.T, _ UpdatePersonOutput, err error) {
				require.ErrorIs(t, err, domainuser.ErrUserNotFound)
			},
		},
		{
			name:  "members cannot be edited",
			input: UpdatePersonInput{UserID: meID, PersonID: otherID, Name: stringPtr("Margaret")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().GetPerson(mock.Anything, otherID).Return(domainuser.User{ID: otherID, HasIdentity: true}, nil)
				repo.EXPECT().IsKnownPerson(mock.Anything, meID, otherID).Return(true, nil)
			},
			assertion: func(t *testing.T, _ UpdatePersonOutput, err error) {
				require.ErrorIs(t, err, domainperson.ErrPlaceholderOnly)
			},
		},
		{
			name:  "email already belongs to someone else",
			input: UpdatePersonInput{UserID: meID, PersonID: otherID, Email: stringPtr("taken@example.com")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().GetPerson(mock.Anything, otherID).Return(placeholder, nil)
				repo.EXPECT().IsKnownPerson(mock.Anything, meID, otherID).Return(true, nil)
				repo.EXPECT().FindPersonByEmail(mock.Anything, "taken@example.com").Return(domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000b003")}, nil)
			},
			assertion: func(t *testing.T, _ UpdatePersonOutput, err error) {
				require.ErrorIs(t, err, domainperson.ErrEmailInUse)
			},
		},
		{
			name:  "name and email are updated",
			input: UpdatePersonInput{UserID: meID, PersonID: otherID, Name: stringPtr(" Margaret "), Email: stringPtr("Margaret@Example.com")},
			setup: func(repo *PersonRepositoryMock) {
				repo.EXPECT().GetPerson(mock.Anything, otherID).Return(placeholder, nil)
				repo.EXPECT().IsKnownPerson(mock.Anything, meID, otherID).Return(true, nil)
				repo.EXPECT().FindPersonByEmail(mock.Anything, "margaret@example.com").Return(domainuser.User{}, domainuser.ErrUserNotFound)
				repo.EXPECT().UpdatePerson(mock.Anything, mock.MatchedBy(func(person domainuser.User) bool {
					return person.ID == otherID && person.Name == "Margaret" && person.Email == "margaret@example.com" && person.UpdatedAt.Equal(now)
				})).RunAndReturn(func(_ context.Context, person domainuser.User) (domainuser.User, error) {
					return person, nil
				})
			},
			assertion: func(t *testing.T, out UpdatePersonOutput, err error) {
				require.NoError(t, err)
				require.Equal(t, "Margaret", out.Person.Name)
				require.Equal(t, "margaret@example.com", out.Person.Email)
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service, personRepo, _, _, _ := newTestService(t)
			if tt.setup != nil {
				tt.setup(personRepo)
			}
			out, err := service.UpdatePerson(ctx, tt.input)
			tt.assertion(t, out, err)
		})
	}
}

func TestPeopleServiceRemoveFriend(t *testing.T) {
	t.Parallel()

	person := domainuser.User{ID: otherID, Name: "Sam"}

	t.Run("unsettled friend who owes me is named with the amount", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, _, balanceChecker := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(true, nil)
		balanceChecker.EXPECT().IsFriendSettled(mock.Anything, meID, otherID).Return(false, nil)
		balanceChecker.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{Me: meID, Other: otherID}).Return(balanceservice.FriendBalanceOutput{
			Person:   person,
			Balances: []money.Money{{Currency: "USD", AmountMinor: 333}},
		}, nil)

		err := service.RemoveFriend(ctx, RemoveFriendInput{UserID: meID, PersonID: otherID})
		require.ErrorIs(t, err, domainperson.ErrBalanceNotSettled)
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "Sam still has a balance with you (owes you USD 3.33). Settle up before removing them.", balanceErr.Detail)
	})

	t.Run("unsettled friend I owe is named with the amount", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, _, balanceChecker := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(true, nil)
		balanceChecker.EXPECT().IsFriendSettled(mock.Anything, meID, otherID).Return(false, nil)
		balanceChecker.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{Me: meID, Other: otherID}).Return(balanceservice.FriendBalanceOutput{
			Person:   person,
			Balances: []money.Money{{Currency: "EUR", AmountMinor: -1250}},
		}, nil)

		err := service.RemoveFriend(ctx, RemoveFriendInput{UserID: meID, PersonID: otherID})
		require.ErrorIs(t, err, domainperson.ErrBalanceNotSettled)
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "Sam still has a balance with you (you owe them EUR 12.50). Settle up before removing them.", balanceErr.Detail)
	})

	t.Run("unsettled friend with a lowercase name is capitalised", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, _, balanceChecker := newTestService(t)
		lower := domainuser.User{ID: otherID, Name: "sam"}
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(lower, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(true, nil)
		balanceChecker.EXPECT().IsFriendSettled(mock.Anything, meID, otherID).Return(false, nil)
		balanceChecker.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{Me: meID, Other: otherID}).Return(balanceservice.FriendBalanceOutput{
			Person:   lower,
			Balances: []money.Money{{Currency: "USD", AmountMinor: 333}},
		}, nil)

		err := service.RemoveFriend(ctx, RemoveFriendInput{UserID: meID, PersonID: otherID})
		require.ErrorIs(t, err, domainperson.ErrBalanceNotSettled)
		var balanceErr *BalanceNotSettledError
		require.ErrorAs(t, err, &balanceErr)
		require.Equal(t, "Sam still has a balance with you (owes you USD 3.33). Settle up before removing them.", balanceErr.Detail)
	})

	t.Run("settled friend is removed", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, _, balanceChecker := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(true, nil)
		balanceChecker.EXPECT().IsFriendSettled(mock.Anything, meID, otherID).Return(true, nil)
		personRepo.EXPECT().DeleteFriend(mock.Anything, meID, otherID).Return(nil)

		require.NoError(t, service.RemoveFriend(ctx, RemoveFriendInput{UserID: meID, PersonID: otherID}))
	})

	t.Run("non friend is a no-op", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, _, _ := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(false, nil)

		require.NoError(t, service.RemoveFriend(ctx, RemoveFriendInput{UserID: meID, PersonID: otherID}))
	})
}

func TestPeopleServiceSendReminder(t *testing.T) {
	t.Parallel()

	person := domainuser.User{ID: otherID, Name: "Sam Chen"}

	t.Run("reminding yourself fails", func(t *testing.T) {
		t.Parallel()

		service, _, _, _, _ := newTestService(t)
		require.ErrorIs(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: meID}), domainperson.ErrCannotRemindSelf)
	})

	t.Run("direct reminder records reminder_sent for the person", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, recorder, balances := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(true, nil)
		balances.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{Me: meID, Other: otherID}).Return(balanceservice.FriendBalanceOutput{
			Balances: []money.Money{{Currency: "USD", AmountMinor: -500}, {Currency: "CAD", AmountMinor: 200}},
		}, nil)
		recorder.EXPECT().Record(mock.Anything, mock.MatchedBy(func(input domainactivity.NewActivity) bool {
			return input.Kind == domainactivity.KindReminderSent &&
				input.ActorUserID == meID &&
				input.GroupID == uuid.Nil &&
				input.Payload.SubjectPersonID != nil &&
				*input.Payload.SubjectPersonID == otherID &&
				input.Payload.GroupName == "" &&
				cmp.Equal([]uuid.UUID{otherID}, input.Recipients) &&
				input.CreatedAt.Equal(now)
		})).Return(domainactivity.Activity{}, nil)

		require.NoError(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: otherID}))
	})

	t.Run("group reminder includes the group and needs two members", func(t *testing.T) {
		t.Parallel()

		groupID := uuid.MustParse("0195df03-b401-7000-8000-00000000b004")
		group := domaingroup.Group{ID: groupID, Name: "Flat", Members: []domaingroup.Member{
			{User: domainuser.User{ID: meID}}, {User: person},
		}}
		service, personRepo, groupRepo, recorder, balances := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(group, nil)
		balances.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: groupID, ViewerID: meID}).Return(balanceservice.GroupBalancesOutput{
			Debts: []balanceservice.Debt{{From: person, To: domainuser.User{ID: meID}, Currency: "USD", AmountMinor: 200}},
		}, nil)
		recorder.EXPECT().Record(mock.Anything, mock.MatchedBy(func(input domainactivity.NewActivity) bool {
			return input.Kind == domainactivity.KindReminderSent &&
				input.GroupID == groupID &&
				input.Payload.GroupName == "Flat" &&
				input.ViaAgent
		})).Return(domainactivity.Activity{}, nil)

		require.NoError(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: otherID, GroupID: groupID, ViaAgent: true}))
	})

	for _, tt := range []struct {
		name     string
		balances []money.Money
	}{
		{name: "settled friend"},
		{name: "I only owe the friend", balances: []money.Money{{Currency: "USD", AmountMinor: -500}}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			service, personRepo, _, _, balances := newTestService(t)
			personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
			personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(true, nil)
			balances.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{Me: meID, Other: otherID}).Return(balanceservice.FriendBalanceOutput{
				Balances: tt.balances,
			}, nil)

			require.ErrorIs(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: otherID}), domainperson.ErrNoDebtToRemind)
		})
	}

	t.Run("a group debt to somebody else does not allow a reminder", func(t *testing.T) {
		t.Parallel()
		groupID := uuid.MustParse("0195df03-b401-7000-8000-00000000b004")
		thirdID := uuid.MustParse("0195df03-b401-7000-8000-00000000b003")
		group := domaingroup.Group{ID: groupID, Members: []domaingroup.Member{
			{User: domainuser.User{ID: meID}}, {User: person}, {User: domainuser.User{ID: thirdID}},
		}}
		service, personRepo, groupRepo, _, balances := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(group, nil)
		balances.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: groupID, ViewerID: meID}).Return(balanceservice.GroupBalancesOutput{
			Debts: []balanceservice.Debt{{From: person, To: domainuser.User{ID: thirdID}, Currency: "USD", AmountMinor: 200}},
		}, nil)

		require.ErrorIs(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: otherID, GroupID: groupID}), domainperson.ErrNoDebtToRemind)
	})

	t.Run("group reminder rejects a non member", func(t *testing.T) {
		t.Parallel()

		groupID := uuid.MustParse("0195df03-b401-7000-8000-00000000b005")
		group := domaingroup.Group{ID: groupID, Name: "Flat", Members: []domaingroup.Member{{User: person}}}
		service, personRepo, groupRepo, _, _ := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		groupRepo.EXPECT().GetGroup(mock.Anything, groupID).Return(group, nil)

		require.ErrorIs(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: otherID, GroupID: groupID}), domaingroup.ErrGroupNotFound)
	})

	t.Run("direct reminder needs a friendship", func(t *testing.T) {
		t.Parallel()

		service, personRepo, _, _, _ := newTestService(t)
		personRepo.EXPECT().GetPerson(mock.Anything, otherID).Return(person, nil)
		personRepo.EXPECT().IsFriend(mock.Anything, meID, otherID).Return(false, nil)

		require.ErrorIs(t, service.SendReminder(ctx, SendReminderInput{UserID: meID, PersonID: otherID}), domainperson.ErrFriendNotFound)
	})
}

func stringPtr(value string) *string {
	return &value
}
