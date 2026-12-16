package group

import (
	"context"

	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

type GroupRepository interface {
	CreateGroup(ctx context.Context, group domaingroup.Group, viaAgent bool) (domaingroup.Group, error)
	GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error)
	GetGroupByInviteToken(ctx context.Context, inviteToken string) (domaingroup.Group, error)
	ListGroupsForUser(ctx context.Context, userID uuid.UUID, includeArchived bool) ([]domaingroup.Group, error)
	UpdateGroup(ctx context.Context, update domaingroup.Update) (domaingroup.Group, error)
	SetArchived(ctx context.Context, update domaingroup.ArchiveUpdate) (domaingroup.Group, error)
	RotateInvite(ctx context.Context, update domaingroup.RotateInvite) (domaingroup.Group, error)
	// DeleteArchivedGroup deletes an archived group, returning ErrGroupNotArchived when the group exists but is active and ErrGroupNotFound when it does not exist.
	DeleteArchivedGroup(ctx context.Context, groupID uuid.UUID) error
	AddMember(ctx context.Context, input domaingroup.MemberAdd) (domaingroup.Group, error)
	RemoveMember(ctx context.Context, input domaingroup.MemberRemove) (domaingroup.Group, error)
	Join(ctx context.Context, input domaingroup.Join) (domaingroup.Group, bool, error)
	ClaimPlaceholder(ctx context.Context, input domaingroup.Claim) (domaingroup.Group, error)
	IsMember(ctx context.Context, groupID, userID uuid.UUID) (bool, error)
	ListClaimablePlaceholders(ctx context.Context, groupID uuid.UUID) ([]domainuser.User, error)
}
type BlockChecker interface {
	IsBlocked(context.Context, uuid.UUID, uuid.UUID) (bool, error)
}

type PersonRepository interface {
	GetPerson(ctx context.Context, personID uuid.UUID) (domainuser.User, error)
	FindPersonByEmail(ctx context.Context, email string) (domainuser.User, error)
	CreatePerson(ctx context.Context, person domainuser.User) (domainuser.User, error)
}

// BalanceChecker answers whether a group or one member is square and explains
// the amounts when removing a member is blocked. The balances service implements
// it.
type BalanceChecker interface {
	IsGroupMemberSettled(ctx context.Context, groupID, personID uuid.UUID) (bool, error)
	IsGroupSettled(ctx context.Context, groupID uuid.UUID) (bool, error)
	IsFriendSettled(ctx context.Context, me, other uuid.UUID) (bool, error)
	GetGroupBalances(ctx context.Context, input balanceservice.GroupBalancesInput) (balanceservice.GroupBalancesOutput, error)
}

type MemberSpec struct {
	PersonID uuid.UUID
	Name     string
	Email    string
}

type CreateGroupInput struct {
	User            domainuser.User
	Name            string
	Kind            string
	DefaultCurrency string
	Members         []MemberSpec
	ViaAgent        bool
}

type CreateGroupOutput struct {
	Group domaingroup.Group
}

type ListGroupsInput struct {
	UserID          uuid.UUID
	IncludeArchived bool
}

type ListGroupsOutput struct {
	Groups []domaingroup.Group
}

type GetGroupInput struct {
	UserID  uuid.UUID
	GroupID uuid.UUID
}

type GetGroupOutput struct {
	Group domaingroup.Group
}

type UpdateGroupInput struct {
	UserID          uuid.UUID
	GroupID         uuid.UUID
	Name            *string
	Kind            *string
	DefaultCurrency *string
	SimplifyDebts   *bool
	DefaultWeights  *[]domaingroup.MemberWeight
	ViaAgent        bool
}

type UpdateGroupOutput struct {
	Group domaingroup.Group
}

type SetArchivedInput struct {
	UserID   uuid.UUID
	GroupID  uuid.UUID
	Archived bool
	ViaAgent bool
}

type SetArchivedOutput struct {
	Group domaingroup.Group
}

type DeleteGroupInput struct {
	UserID  uuid.UUID
	GroupID uuid.UUID
}

type AddMemberInput struct {
	UserID   uuid.UUID
	GroupID  uuid.UUID
	PersonID uuid.UUID
	Name     string
	Email    string
	ViaAgent bool
}

type AddMemberOutput struct {
	Group  domaingroup.Group
	Member domaingroup.Member
}

type RemoveMemberInput struct {
	UserID   uuid.UUID
	GroupID  uuid.UUID
	PersonID uuid.UUID
	ViaAgent bool
}

type RotateInviteInput struct {
	UserID   uuid.UUID
	GroupID  uuid.UUID
	ViaAgent bool
}

type RotateInviteOutput struct {
	Group domaingroup.Group
}

type PreviewInviteInput struct {
	Token string
}

type PreviewInviteOutput struct {
	Group     domaingroup.Group
	Claimable []domainuser.User
}

type AcceptInviteInput struct {
	User          domainuser.User
	Token         string
	ClaimPersonID uuid.UUID
	ViaAgent      bool
}

type AcceptInviteOutput struct {
	Group domaingroup.Group
}
