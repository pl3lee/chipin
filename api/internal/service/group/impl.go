package group

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type GroupServiceImpl struct {
	groupRepository  GroupRepository
	personRepository PersonRepository
	balanceChecker   BalanceChecker
	analytics        domainanalytics.Recorder
	now              func() time.Time
	newID            func() (uuid.UUID, error)
	blockChecker     BlockChecker
}

func NewGroupService(
	groupRepository GroupRepository,
	personRepository PersonRepository,
	balanceChecker BalanceChecker,
	analytics domainanalytics.Recorder,
	blockChecker BlockChecker,
) *GroupServiceImpl {
	return &GroupServiceImpl{
		groupRepository:  groupRepository,
		personRepository: personRepository,
		balanceChecker:   balanceChecker,
		analytics:        analytics,
		now:              func() time.Time { return time.Now().UTC() },
		newID:            uuid.NewV7,
		blockChecker:     blockChecker,
	}
}

func (s *GroupServiceImpl) CreateGroup(ctx context.Context, input CreateGroupInput) (CreateGroupOutput, error) {
	name, err := domaingroup.NormalizeName(input.Name)
	if err != nil {
		return CreateGroupOutput{}, err
	}
	kind, err := domaingroup.ParseKind(input.Kind)
	if err != nil {
		return CreateGroupOutput{}, err
	}
	currencyCode := input.DefaultCurrency
	if strings.TrimSpace(currencyCode) == "" {
		currencyCode = input.User.NormalizedDefaultCurrency()
	}
	currency, err := money.ParseCurrency(currencyCode)
	if err != nil {
		return CreateGroupOutput{}, fmt.Errorf("validate default currency: %w", domaingroup.ErrInvalidCurrency)
	}

	members := make([]domaingroup.Member, 0, len(input.Members)+1)
	seen := make(map[uuid.UUID]struct{}, len(input.Members)+1)
	addMember := func(person domainuser.User) {
		if _, exists := seen[person.ID]; exists {
			return
		}
		seen[person.ID] = struct{}{}
		members = append(members, domaingroup.Member{User: person})
	}

	addMember(input.User)
	for _, spec := range input.Members {
		person, resolveErr := s.resolvePerson(ctx, input.User.ID, spec)
		if resolveErr != nil {
			return CreateGroupOutput{}, resolveErr
		}
		if err := s.ensureNotBlocked(ctx, input.User.ID, person.ID); err != nil {
			return CreateGroupOutput{}, err
		}
		addMember(person)
	}

	groupID, err := s.newID()
	if err != nil {
		return CreateGroupOutput{}, fmt.Errorf("new group id: %w", err)
	}
	inviteToken, err := domaingroup.NewInviteToken()
	if err != nil {
		return CreateGroupOutput{}, err
	}
	now := s.now()

	group, err := domaingroup.Group{
		ID:              groupID,
		Name:            moderation.Mask(ctx, moderation.GroupName, name),
		Kind:            kind,
		DefaultCurrency: currency,
		SimplifyDebts:   true,
		InviteToken:     inviteToken,
		CreatedByUserID: input.User.ID,
		CreatedAt:       now,
		UpdatedAt:       now,
		Members:         members,
	}.Validated()
	if err != nil {
		return CreateGroupOutput{}, err
	}

	created, createErr := s.groupRepository.CreateGroup(ctx, group, input.ViaAgent)
	if createErr != nil {
		return CreateGroupOutput{}, fmt.Errorf("create group: %w", createErr)
	}

	s.analytics.GroupCreated(ctx, input.User.ID.String(), domainanalytics.GroupCreatedProperties{Kind: string(created.Kind)})
	domainanalytics.Record(ctx, s.analytics, input.User.ID.String(), domainanalytics.EventInviteCreated, "")

	return CreateGroupOutput{Group: created}, nil
}

func (s *GroupServiceImpl) ListGroups(ctx context.Context, input ListGroupsInput) (ListGroupsOutput, error) {
	groups, err := s.groupRepository.ListGroupsForUser(ctx, input.UserID, input.IncludeArchived)
	if err != nil {
		return ListGroupsOutput{}, fmt.Errorf("list groups: %w", err)
	}

	return ListGroupsOutput{Groups: groups}, nil
}

func (s *GroupServiceImpl) GetGroup(ctx context.Context, input GetGroupInput) (GetGroupOutput, error) {
	group, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return GetGroupOutput{}, err
	}

	return GetGroupOutput{Group: group}, nil
}

func (s *GroupServiceImpl) UpdateGroup(ctx context.Context, input UpdateGroupInput) (UpdateGroupOutput, error) {
	current, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return UpdateGroupOutput{}, err
	}

	updated := current
	changedFields := make([]string, 0, 5)

	if input.Name != nil {
		name, nameErr := domaingroup.NormalizeName(*input.Name)
		if nameErr != nil {
			return UpdateGroupOutput{}, nameErr
		}
		if name != current.Name {
			updated.Name = moderation.Mask(ctx, moderation.GroupName, name)
		}
		changedFields = append(changedFields, "name")
	}
	if input.Kind != nil {
		kind, kindErr := domaingroup.ParseKind(*input.Kind)
		if kindErr != nil {
			return UpdateGroupOutput{}, kindErr
		}
		updated.Kind = kind
		changedFields = append(changedFields, "kind")
	}
	if input.DefaultCurrency != nil {
		currency, currencyErr := money.ParseCurrency(*input.DefaultCurrency)
		if currencyErr != nil {
			return UpdateGroupOutput{}, fmt.Errorf("validate default currency: %w", domaingroup.ErrInvalidCurrency)
		}
		updated.DefaultCurrency = currency
		changedFields = append(changedFields, "default_currency")
	}
	if input.SimplifyDebts != nil {
		updated.SimplifyDebts = *input.SimplifyDebts
		changedFields = append(changedFields, "simplify_debts")
	}

	var weights *[]domaingroup.MemberWeight
	if input.DefaultWeights != nil {
		validated, weightErr := validateWeights(current, *input.DefaultWeights)
		if weightErr != nil {
			return UpdateGroupOutput{}, weightErr
		}
		weights = &validated
		changedFields = append(changedFields, "default_weights")
	}

	result, updateErr := s.groupRepository.UpdateGroup(ctx, domaingroup.Update{
		ID:              current.ID,
		Name:            updated.Name,
		Kind:            updated.Kind,
		DefaultCurrency: updated.DefaultCurrency,
		SimplifyDebts:   updated.SimplifyDebts,
		DefaultWeights:  weights,
		ActorUserID:     input.UserID,
		ViaAgent:        input.ViaAgent,
		ChangedFields:   changedFields,
		UpdatedAt:       s.now(),
	})
	if updateErr != nil {
		return UpdateGroupOutput{}, fmt.Errorf("update group: %w", updateErr)
	}

	return UpdateGroupOutput{Group: result}, nil
}

func (s *GroupServiceImpl) SetArchived(ctx context.Context, input SetArchivedInput) (SetArchivedOutput, error) {
	current, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return SetArchivedOutput{}, err
	}
	if current.IsArchived() == input.Archived {
		return SetArchivedOutput{Group: current}, nil
	}

	now := s.now()
	var archivedAt *time.Time
	if input.Archived {
		archivedAt = &now
	}

	updated, updateErr := s.groupRepository.SetArchived(ctx, domaingroup.ArchiveUpdate{
		ID:          current.ID,
		ArchivedAt:  archivedAt,
		ActorUserID: input.UserID,
		ViaAgent:    input.ViaAgent,
		UpdatedAt:   now,
	})
	if updateErr != nil {
		return SetArchivedOutput{}, fmt.Errorf("archive group: %w", updateErr)
	}

	return SetArchivedOutput{Group: updated}, nil
}

// DeleteGroup removes an archived group only when every member's balance is zero.
// It returns ErrGroupNotArchived for an active group and ErrBalanceNotSettled for an unsettled one.
func (s *GroupServiceImpl) DeleteGroup(ctx context.Context, input DeleteGroupInput) error {
	group, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return err
	}
	if !group.IsArchived() {
		return domaingroup.ErrGroupNotArchived
	}

	settled, err := s.balanceChecker.IsGroupSettled(ctx, input.GroupID)
	if err != nil {
		return fmt.Errorf("check group balance: %w", err)
	}
	if !settled {
		return domaingroup.ErrBalanceNotSettled
	}

	if err := s.groupRepository.DeleteArchivedGroup(ctx, input.GroupID); err != nil {
		return fmt.Errorf("delete group: %w", err)
	}

	return nil
}

func (s *GroupServiceImpl) AddMember(ctx context.Context, input AddMemberInput) (AddMemberOutput, error) {
	current, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return AddMemberOutput{}, err
	}

	if input.PersonID != uuid.Nil && current.IsMember(input.PersonID) {
		return AddMemberOutput{}, domaingroup.ErrAlreadyMember
	}

	person, err := s.resolvePerson(ctx, input.UserID, MemberSpec{
		PersonID: input.PersonID,
		Name:     input.Name,
		Email:    input.Email,
	})
	if err != nil {
		return AddMemberOutput{}, err
	}
	if current.IsMember(person.ID) {
		return AddMemberOutput{}, domaingroup.ErrAlreadyMember
	}
	if err := s.ensureNotBlocked(ctx, input.UserID, person.ID); err != nil {
		return AddMemberOutput{}, err
	}

	updated, addErr := s.groupRepository.AddMember(ctx, domaingroup.MemberAdd{
		GroupID:     current.ID,
		Person:      person,
		ActorUserID: input.UserID,
		ViaAgent:    input.ViaAgent,
		JoinedAt:    s.now(),
	})
	if addErr != nil {
		return AddMemberOutput{}, fmt.Errorf("add group member: %w", addErr)
	}

	member, ok := updated.Member(person.ID)
	if !ok {
		return AddMemberOutput{}, fmt.Errorf("add group member: member missing after insert")
	}

	return AddMemberOutput{Group: updated, Member: member}, nil
}

// RemoveMember removes a current member or lets the caller leave, only when
// that person's balance in the group is zero.
func (s *GroupServiceImpl) RemoveMember(ctx context.Context, input RemoveMemberInput) error {
	current, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return err
	}

	member, ok := current.Member(input.PersonID)
	if !ok {
		return fmt.Errorf("remove group member: %w", domaingroup.ErrMemberNotFound)
	}

	settled, err := s.balanceChecker.IsGroupMemberSettled(ctx, current.ID, input.PersonID)
	if err != nil {
		return fmt.Errorf("check member balance: %w", err)
	}
	if !settled {
		detail, detailErr := s.memberBalanceDetail(ctx, current.ID, input.UserID, member.User.ID, member.User.Name)
		if detailErr != nil {
			return fmt.Errorf("remove group member: %w", detailErr)
		}

		return &BalanceNotSettledError{Detail: detail}
	}

	if _, removeErr := s.groupRepository.RemoveMember(ctx, domaingroup.MemberRemove{
		GroupID:     current.ID,
		Person:      member.User,
		ActorUserID: input.UserID,
		ViaAgent:    input.ViaAgent,
		RemovedAt:   s.now(),
	}); removeErr != nil {
		return fmt.Errorf("remove group member: %w", removeErr)
	}

	return nil
}

func (s *GroupServiceImpl) RotateInvite(ctx context.Context, input RotateInviteInput) (RotateInviteOutput, error) {
	current, err := s.memberGroup(ctx, input.UserID, input.GroupID)
	if err != nil {
		return RotateInviteOutput{}, err
	}

	inviteToken, err := domaingroup.NewInviteToken()
	if err != nil {
		return RotateInviteOutput{}, err
	}

	updated, rotateErr := s.groupRepository.RotateInvite(ctx, domaingroup.RotateInvite{
		GroupID:     current.ID,
		InviteToken: inviteToken,
		ActorUserID: input.UserID,
		ViaAgent:    input.ViaAgent,
		UpdatedAt:   s.now(),
	})
	if rotateErr != nil {
		return RotateInviteOutput{}, fmt.Errorf("rotate invite: %w", rotateErr)
	}

	domainanalytics.Record(ctx, s.analytics, input.UserID.String(), domainanalytics.EventInviteCreated, "")

	return RotateInviteOutput{Group: updated}, nil
}

func (s *GroupServiceImpl) PreviewInvite(ctx context.Context, input PreviewInviteInput) (PreviewInviteOutput, error) {
	group, err := s.groupRepository.GetGroupByInviteToken(ctx, input.Token)
	if err != nil {
		return PreviewInviteOutput{}, fmt.Errorf("preview invite: %w", err)
	}

	claimable, err := s.groupRepository.ListClaimablePlaceholders(ctx, group.ID)
	if err != nil {
		return PreviewInviteOutput{}, fmt.Errorf("preview invite: %w", err)
	}

	return PreviewInviteOutput{Group: group, Claimable: claimable}, nil
}

// AcceptInvite joins the group, or claims a name-only placeholder so every
// expense and friendship follows the claimer.
func (s *GroupServiceImpl) AcceptInvite(ctx context.Context, input AcceptInviteInput) (AcceptInviteOutput, error) {
	group, err := s.groupRepository.GetGroupByInviteToken(ctx, input.Token)
	if err != nil {
		return AcceptInviteOutput{}, fmt.Errorf("accept invite: %w", err)
	}

	if !group.IsMember(input.User.ID) {
		for _, member := range group.LiveMembers() {
			if err := s.ensureNotBlocked(ctx, input.User.ID, member.User.ID); err != nil {
				return AcceptInviteOutput{}, err
			}
		}
	}

	if input.ClaimPersonID != uuid.Nil {
		if input.ClaimPersonID == input.User.ID {
			return AcceptInviteOutput{}, fmt.Errorf("accept invite: %w", domaingroup.ErrClaimAlreadyMember)
		}

		claimed, claimErr := s.groupRepository.ClaimPlaceholder(ctx, domaingroup.Claim{
			GroupID:       group.ID,
			ClaimerID:     input.User.ID,
			PlaceholderID: input.ClaimPersonID,
			ActorUserID:   input.User.ID,
			ViaAgent:      input.ViaAgent,
			ClaimedAt:     s.now(),
		})
		if claimErr != nil {
			return AcceptInviteOutput{}, fmt.Errorf("accept invite: %w", claimErr)
		}

		domainanalytics.Record(ctx, s.analytics, input.User.ID.String(), domainanalytics.EventInviteAccepted, "")
		domainanalytics.Record(ctx, s.analytics, input.User.ID.String(), domainanalytics.EventGroupJoined, "")

		return AcceptInviteOutput{Group: claimed}, nil
	}

	joined, didJoin, joinErr := s.groupRepository.Join(ctx, domaingroup.Join{
		GroupID:     group.ID,
		Person:      input.User,
		ActorUserID: input.User.ID,
		ViaAgent:    input.ViaAgent,
		JoinedAt:    s.now(),
	})
	if joinErr != nil {
		return AcceptInviteOutput{}, fmt.Errorf("accept invite: %w", joinErr)
	}

	if didJoin {
		domainanalytics.Record(ctx, s.analytics, input.User.ID.String(), domainanalytics.EventInviteAccepted, "")
		domainanalytics.Record(ctx, s.analytics, input.User.ID.String(), domainanalytics.EventGroupJoined, "")
	}

	return AcceptInviteOutput{Group: joined}, nil
}

func (s *GroupServiceImpl) memberGroup(ctx context.Context, userID, groupID uuid.UUID) (domaingroup.Group, error) {
	group, err := s.groupRepository.GetGroup(ctx, groupID)
	if err != nil {
		return domaingroup.Group{}, fmt.Errorf("get group: %w", err)
	}
	if !group.IsMember(userID) {
		return domaingroup.Group{}, fmt.Errorf("get group: %w", domaingroup.ErrGroupNotFound)
	}

	return group, nil
}

func (s *GroupServiceImpl) resolvePerson(ctx context.Context, userID uuid.UUID, spec MemberSpec) (domainuser.User, error) {
	if spec.PersonID != uuid.Nil {
		person, err := s.personRepository.GetPerson(ctx, spec.PersonID)
		if err != nil {
			return domainuser.User{}, fmt.Errorf("get person: %w", err)
		}
		if person.IsDeleted() {
			return domainuser.User{}, fmt.Errorf("resolve person: %w", domainuser.ErrPersonDeleted)
		}

		return person, nil
	}

	name, err := domainperson.NormalizeName(spec.Name)
	if err != nil {
		return domainuser.User{}, err
	}
	email, err := domainperson.NormalizeEmail(spec.Email)
	if err != nil {
		return domainuser.User{}, err
	}

	if email != "" {
		existing, findErr := s.personRepository.FindPersonByEmail(ctx, email)
		switch {
		case findErr == nil:
			if existing.IsDeleted() {
				return domainuser.User{}, fmt.Errorf("resolve person: %w", domainuser.ErrPersonDeleted)
			}

			return existing, nil
		case errors.Is(findErr, domainuser.ErrUserNotFound):
		default:
			return domainuser.User{}, fmt.Errorf("find person by email: %w", findErr)
		}
	}

	personID, err := s.newID()
	if err != nil {
		return domainuser.User{}, fmt.Errorf("new person id: %w", err)
	}
	now := s.now()
	createdUser := domainuser.NewPlaceholder(personID, moderation.Mask(ctx, moderation.DisplayName, name), userID, now)
	createdUser.Email = email
	created, createErr := s.personRepository.CreatePerson(ctx, createdUser)
	if createErr != nil {
		if errors.Is(createErr, domainuser.ErrUserAlreadyExists) && email != "" {
			existing, findErr := s.personRepository.FindPersonByEmail(ctx, email)
			if findErr == nil {
				return existing, nil
			}
		}

		return domainuser.User{}, fmt.Errorf("create person: %w", createErr)
	}

	return created, nil
}

func validateWeights(group domaingroup.Group, weights []domaingroup.MemberWeight) ([]domaingroup.MemberWeight, error) {
	if len(weights) == 0 {
		return []domaingroup.MemberWeight{}, nil
	}

	validated := make([]domaingroup.MemberWeight, 0, len(weights))
	seen := make(map[uuid.UUID]struct{}, len(weights))

	for _, weight := range weights {
		if weight.Weight <= 0 {
			return nil, fmt.Errorf("%w: weight must be positive", domaingroup.ErrInvalidWeight)
		}
		if !group.IsMember(weight.PersonID) {
			return nil, fmt.Errorf("%w: person is not a current member", domaingroup.ErrInvalidMember)
		}
		if _, exists := seen[weight.PersonID]; exists {
			return nil, fmt.Errorf("%w: person is listed twice", domaingroup.ErrInvalidMember)
		}
		seen[weight.PersonID] = struct{}{}
		validated = append(validated, weight)
	}

	missing := make([]string, 0, len(group.Members))
	for _, member := range group.LiveMembers() {
		if _, ok := seen[member.User.ID]; !ok {
			missing = append(missing, member.User.Name)
		}
	}
	if len(missing) > 0 {
		return nil, &MissingDefaultWeightMembersError{Names: missing}
	}

	return validated, nil
}

func (s *GroupServiceImpl) ensureNotBlocked(ctx context.Context, a, b uuid.UUID) error {
	blocked, err := s.blockChecker.IsBlocked(ctx, a, b)
	if err != nil {
		return fmt.Errorf("check person block: %w", err)
	}
	if blocked {
		return domainblock.ErrPersonBlocked
	}
	return nil
}
