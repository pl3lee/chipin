package people

import (
	"context"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

type PersonRepository interface {
	SearchPeople(ctx context.Context, userID uuid.UUID, query string) ([]domainuser.User, error)
	ListKnownPeople(ctx context.Context, userID uuid.UUID) ([]domainuser.User, error)
	ListFriends(ctx context.Context, userID uuid.UUID) ([]domainuser.User, error)
	AddFriend(ctx context.Context, userAID, userBID uuid.UUID) error
	DeleteFriend(ctx context.Context, userAID, userBID uuid.UUID) error
	IsFriend(ctx context.Context, userAID, userBID uuid.UUID) (bool, error)
	IsKnownPerson(ctx context.Context, userID, personID uuid.UUID) (bool, error)
	FindPersonByEmail(ctx context.Context, email string) (domainuser.User, error)
	CreatePerson(ctx context.Context, person domainuser.User) (domainuser.User, error)
	GetPerson(ctx context.Context, personID uuid.UUID) (domainuser.User, error)
	UpdatePerson(ctx context.Context, person domainuser.User) (domainuser.User, error)
}
type BlockChecker interface {
	IsBlocked(context.Context, uuid.UUID, uuid.UUID) (bool, error)
}

type GroupRepository interface {
	GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error)
}

type ActivityRecorder interface {
	Record(ctx context.Context, input domainactivity.NewActivity) (domainactivity.Activity, error)
}

// BalanceChecker supplies settlement state and balances for friend removal
// and reminder eligibility. The balances service owns the debt direction and
// simplification rules used by the screens and reminder checks.
type BalanceChecker interface {
	IsGroupMemberSettled(ctx context.Context, groupID, personID uuid.UUID) (bool, error)
	IsGroupSettled(ctx context.Context, groupID uuid.UUID) (bool, error)
	IsFriendSettled(ctx context.Context, me, other uuid.UUID) (bool, error)
	GetFriendBalance(ctx context.Context, input balanceservice.FriendBalanceInput) (balanceservice.FriendBalanceOutput, error)
	GetGroupBalances(ctx context.Context, input balanceservice.GroupBalancesInput) (balanceservice.GroupBalancesOutput, error)
}

type SearchPeopleInput struct {
	UserID uuid.UUID
	Query  string
}

type SearchPeopleOutput struct {
	People []domainuser.User
}

type ListKnownPeopleInput struct {
	UserID uuid.UUID
}

type ListKnownPeopleOutput struct {
	People []domainuser.User
}

type ListFriendsInput struct {
	UserID uuid.UUID
}

type ListFriendsOutput struct {
	Friends []domainuser.User
}

type AddFriendInput struct {
	UserID uuid.UUID
	Name   string
	Email  *string
}

type AddFriendOutput struct {
	Person domainuser.User
}

type RemoveFriendInput struct {
	UserID   uuid.UUID
	PersonID uuid.UUID
}

type UpdatePersonInput struct {
	UserID   uuid.UUID
	PersonID uuid.UUID
	Name     *string
	Email    *string
}

type UpdatePersonOutput struct {
	Person domainuser.User
}

// SendReminderInput asks one person to settle up, in a group or between
// friends.
type SendReminderInput struct {
	UserID   uuid.UUID
	PersonID uuid.UUID
	GroupID  uuid.UUID
	ViaAgent bool
}
