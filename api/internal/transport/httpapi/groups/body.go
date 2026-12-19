package groups

import (
	"context"
	"errors"
	"time"

	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type GroupMemberBody struct {
	persontransport.Person
	DefaultWeight *int32 `json:"default_weight"`
}

type GroupBody struct {
	ID              string            `json:"id"`
	Name            string            `json:"name"`
	Kind            string            `json:"kind"`
	DefaultCurrency string            `json:"default_currency"`
	SimplifyDebts   bool              `json:"simplify_debts"`
	ArchivedAt      *string           `json:"archived_at"`
	CreatedAt       string            `json:"created_at"`
	Members         []GroupMemberBody `json:"members"`
	InviteURL       string            `json:"invite_url"`
}

func NewGroupBody(group domaingroup.Group, publicAppOrigin string) GroupBody {
	members := make([]GroupMemberBody, 0, len(group.Members))
	for _, member := range group.Members {
		members = append(members, newGroupMemberBody(group, member))
	}

	return GroupBody{
		ID:              group.ID.String(),
		Name:            group.Name,
		Kind:            string(group.Kind),
		DefaultCurrency: string(group.DefaultCurrency),
		SimplifyDebts:   group.SimplifyDebts,
		ArchivedAt:      formatOptionalTimestamp(group.ArchivedAt),
		CreatedAt:       formatTimestamp(group.CreatedAt),
		Members:         members,
		InviteURL:       group.InviteURL(publicAppOrigin),
	}
}

func newGroupMemberBody(group domaingroup.Group, member domaingroup.Member) GroupMemberBody {
	return GroupMemberBody{
		Person:        persontransport.New(member.User),
		DefaultWeight: group.EffectiveWeight(member.User.ID),
	}
}

func formatTimestamp(value time.Time) string {
	return value.UTC().Format(time.RFC3339)
}

func formatOptionalTimestamp(value *time.Time) *string {
	if value == nil {
		return nil
	}

	formatted := formatTimestamp(*value)

	return &formatted
}

func MapError(ctx context.Context, err error) error {
	var balanceErr *groupservice.BalanceNotSettledError
	var missingWeightsErr *groupservice.MissingDefaultWeightMembersError

	switch {
	case errors.Is(err, domainblock.ErrPersonBlocked):
		return sharedapi.Conflict(sharedapi.ErrorKeyPersonBlocked, "You can't add this person.")
	case errors.As(err, &balanceErr):
		return sharedapi.Conflict(sharedapi.ErrorKeyBalanceNotSettled, balanceErr.Detail)
	case errors.Is(err, domaingroup.ErrGroupNotFound),
		errors.Is(err, domaingroup.ErrNotMember):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group not found")
	case errors.Is(err, domaingroup.ErrMemberNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "group member not found")
	case errors.Is(err, domaingroup.ErrInviteNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "invite not found")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	case errors.Is(err, domainuser.ErrPersonDeleted):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "a deleted person cannot be added to a group")
	case errors.Is(err, domaingroup.ErrAlreadyMember):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person is already a member of this group")
	case errors.Is(err, domaingroup.ErrInvalidName):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidName, "name must be between 1 and 80 characters")
	case errors.Is(err, domaingroup.ErrInvalidKind):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "kind must be one of home, trip, couple, other")
	case errors.Is(err, domaingroup.ErrInvalidCurrency):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidCurrency, "default_currency must be a three-letter ISO 4217 currency code")
	case errors.As(err, &missingWeightsErr):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, missingWeightsErr.Error())
	case errors.Is(err, domaingroup.ErrInvalidWeight):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "weight must be a positive whole number")
	case errors.Is(err, domaingroup.ErrInvalidMember):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "default_weights must name current members once with positive weights")
	case errors.Is(err, domainperson.ErrInvalidName):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidName, "name must be between 1 and 80 characters")
	case errors.Is(err, domainperson.ErrInvalidEmail):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidEmail, "email must be a valid email address")
	case errors.Is(err, domaingroup.ErrClaimNotAllowed):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "that person cannot be claimed: only a name-only placeholder in this group can be claimed")
	case errors.Is(err, domaingroup.ErrClaimAlreadyMember):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, "you are already a member of this group, so there is no placeholder to claim")
	case errors.Is(err, domaingroup.ErrClaimExpenseConflict):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidRequest, "you and that placeholder both appear in the same expense; resolve that expense before claiming")
	case errors.Is(err, domaingroup.ErrBalanceNotSettled):
		return sharedapi.Conflict(sharedapi.ErrorKeyBalanceNotSettled, "Every member's balance in this group must be zero.")
	case errors.Is(err, domaingroup.ErrGroupNotArchived):
		return sharedapi.Conflict(sharedapi.ErrorKeyGroupNotArchived, "Archive this group before you delete it.")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
