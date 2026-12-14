package group

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type GroupRepositoryImpl struct {
	queries          *sqlc.Queries
	transactor       repositorydb.Transactor
	activityRecorder ActivityRecorder
}

func NewGroupRepository(queries *sqlc.Queries, transactor repositorydb.Transactor, activityRecorder ActivityRecorder) *GroupRepositoryImpl {
	return &GroupRepositoryImpl{
		queries:          queries,
		transactor:       transactor,
		activityRecorder: activityRecorder,
	}
}

// CreateGroup inserts the group, its members, the friendships between every
// pair of members and the group_created activity in one transaction.
func (r *GroupRepositoryImpl) CreateGroup(ctx context.Context, group domaingroup.Group, viaAgent bool) (domaingroup.Group, error) {
	var created domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if _, err := queries.CreateGroup(ctx, sqlc.CreateGroupParams{
			ID:              pgtypeUUID(group.ID),
			Name:            group.Name,
			Kind:            string(group.Kind),
			DefaultCurrency: string(group.DefaultCurrency),
			SimplifyDebts:   group.SimplifyDebts,
			InviteToken:     group.InviteToken,
			CreatedByUserID: pgtypeUUID(group.CreatedByUserID),
			CreatedAt:       pgtypeTimestamptz(group.CreatedAt),
			UpdatedAt:       pgtypeTimestamptz(group.UpdatedAt),
		}); err != nil {
			return err
		}

		for _, member := range group.Members {
			if _, err := queries.AddGroupMember(ctx, sqlc.AddGroupMemberParams{
				GroupID:       pgtypeUUID(group.ID),
				UserID:        pgtypeUUID(member.User.ID),
				DefaultWeight: pgtypeInt4Ptr(member.DefaultWeight),
				JoinedAt:      pgtypeTimestamptz(group.CreatedAt),
			}); err != nil {
				return err
			}
		}

		if err := queries.AddGroupFriendships(ctx, pgtypeUUID(group.ID)); err != nil {
			return err
		}

		if err := r.record(ctx, queries, group, group.CreatedByUserID, viaAgent, domainactivity.KindGroupCreated, domainactivity.Payload{
			GroupName: group.Name,
		}, group.CreatedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, group.ID)
		if err != nil {
			return err
		}
		created = loaded

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("create group: %w", txErr)
	}

	return created, nil
}

func (r *GroupRepositoryImpl) GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error) {
	group, err := loadGroupTx(ctx, r.queries, groupID)
	if err != nil {
		return domaingroup.Group{}, fmt.Errorf("get group: %w", err)
	}

	return group, nil
}

func (r *GroupRepositoryImpl) GetGroupByInviteToken(ctx context.Context, inviteToken string) (domaingroup.Group, error) {
	row, err := r.queries.GetGroupByInviteToken(ctx, inviteToken)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domaingroup.Group{}, fmt.Errorf("get group by invite token: %w", domaingroup.ErrInviteNotFound)
		}

		return domaingroup.Group{}, fmt.Errorf("get group by invite token: %w", err)
	}

	group, err := loadGroupTx(ctx, r.queries, uuidFromPgtype(row.ID))
	if err != nil {
		return domaingroup.Group{}, fmt.Errorf("get group by invite token: %w", err)
	}

	return group, nil
}

// ListGroupsForUser lists the groups the person currently belongs to, most
// recently active first.
func (r *GroupRepositoryImpl) ListGroupsForUser(ctx context.Context, userID uuid.UUID, includeArchived bool) ([]domaingroup.Group, error) {
	rows, err := r.queries.ListGroupsForUser(ctx, sqlc.ListGroupsForUserParams{
		UserID:          pgtypeUUID(userID),
		IncludeArchived: includeArchived,
	})
	if err != nil {
		return nil, fmt.Errorf("list groups: %w", err)
	}

	groups := make([]domaingroup.Group, 0, len(rows))
	for _, row := range rows {
		group := toDomainGroup(row)
		members, memberErr := r.queries.ListGroupMembers(ctx, pgtypeUUID(group.ID))
		if memberErr != nil {
			return nil, fmt.Errorf("list groups: %w", memberErr)
		}
		group.Members = toDomainMembers(members)
		groups = append(groups, group)
	}

	return groups, nil
}

// UpdateGroup writes the group row, optionally replaces the default split
// weights and records group_updated atomically.
func (r *GroupRepositoryImpl) UpdateGroup(ctx context.Context, update domaingroup.Update) (domaingroup.Group, error) {
	var updated domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if _, err := queries.UpdateGroup(ctx, sqlc.UpdateGroupParams{
			ID:              pgtypeUUID(update.ID),
			Name:            update.Name,
			Kind:            string(update.Kind),
			DefaultCurrency: string(update.DefaultCurrency),
			SimplifyDebts:   update.SimplifyDebts,
			UpdatedAt:       pgtypeTimestamptz(update.UpdatedAt),
		}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domaingroup.ErrGroupNotFound
			}

			return err
		}

		if update.DefaultWeights != nil {
			if err := queries.ClearGroupMemberWeights(ctx, pgtypeUUID(update.ID)); err != nil {
				return err
			}
			for _, weight := range *update.DefaultWeights {
				if err := queries.SetGroupMemberWeight(ctx, sqlc.SetGroupMemberWeightParams{
					GroupID:       pgtypeUUID(update.ID),
					UserID:        pgtypeUUID(weight.PersonID),
					DefaultWeight: pgtype.Int4{Int32: weight.Weight, Valid: true},
				}); err != nil {
					return err
				}
			}
		}

		current := domaingroup.Group{ID: update.ID, Name: update.Name}

		if err := r.record(ctx, queries, current, update.ActorUserID, update.ViaAgent, domainactivity.KindGroupUpdated, domainactivity.Payload{
			GroupName:     update.Name,
			ChangedFields: update.ChangedFields,
		}, update.UpdatedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, update.ID)
		if err != nil {
			return err
		}
		updated = loaded

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("update group: %w", txErr)
	}

	return updated, nil
}

func (r *GroupRepositoryImpl) SetArchived(ctx context.Context, update domaingroup.ArchiveUpdate) (domaingroup.Group, error) {
	var updated domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		current, err := loadGroupTx(ctx, queries, update.ID)
		if err != nil {
			return err
		}

		if _, err := queries.SetGroupArchivedAt(ctx, sqlc.SetGroupArchivedAtParams{
			ID:         pgtypeUUID(update.ID),
			ArchivedAt: pgtypeTimestamptzPtr(update.ArchivedAt),
			UpdatedAt:  pgtypeTimestamptz(update.UpdatedAt),
		}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domaingroup.ErrGroupNotFound
			}

			return err
		}

		changedField := "archived"
		if update.ArchivedAt == nil {
			changedField = "unarchived"
		}
		current.ArchivedAt = update.ArchivedAt

		if err := r.record(ctx, queries, current, update.ActorUserID, update.ViaAgent, domainactivity.KindGroupUpdated, domainactivity.Payload{
			GroupName:     current.Name,
			ChangedFields: []string{changedField},
		}, update.UpdatedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, update.ID)
		if err != nil {
			return err
		}
		updated = loaded

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("set group archived: %w", txErr)
	}

	return updated, nil
}

func (r *GroupRepositoryImpl) RotateInvite(ctx context.Context, update domaingroup.RotateInvite) (domaingroup.Group, error) {
	var rotated domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		row, err := queries.RotateGroupInviteToken(ctx, sqlc.RotateGroupInviteTokenParams{
			ID:          pgtypeUUID(update.GroupID),
			InviteToken: update.InviteToken,
			UpdatedAt:   pgtypeTimestamptz(update.UpdatedAt),
		})
		if err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domaingroup.ErrGroupNotFound
			}

			return err
		}

		if err := r.record(ctx, queries, toDomainGroup(row), update.ActorUserID, update.ViaAgent, domainactivity.KindGroupUpdated, domainactivity.Payload{
			GroupName:     row.Name,
			ChangedFields: []string{"invite_token"},
		}, update.UpdatedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, update.GroupID)
		if err != nil {
			return err
		}
		rotated = loaded

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("rotate group invite: %w", txErr)
	}

	return rotated, nil
}

// DeleteGroup removes the group; its member rows, expenses and activities go
// with it through the schema's cascades.
func (r *GroupRepositoryImpl) DeleteGroup(ctx context.Context, groupID uuid.UUID) error {
	rows, err := r.queries.DeleteGroup(ctx, pgtypeUUID(groupID))
	if err != nil {
		return fmt.Errorf("delete group: %w", err)
	}
	if rows == 0 {
		return fmt.Errorf("delete group: %w", domaingroup.ErrGroupNotFound)
	}

	return nil
}

// AddMember adds one person, befriends every pair of current members and
// records member_added atomically.
func (r *GroupRepositoryImpl) AddMember(ctx context.Context, input domaingroup.MemberAdd) (domaingroup.Group, error) {
	var updated domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		var err error
		updated, err = r.AddMemberTx(ctx, queries, input)
		return err
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("add group member: %w", txErr)
	}

	return updated, nil
}

// AddMemberTx adds a member, friendships and activity in the caller's transaction.
func (r *GroupRepositoryImpl) AddMemberTx(ctx context.Context, queries *sqlc.Queries, input domaingroup.MemberAdd) (domaingroup.Group, error) {
	return AddMemberTx(ctx, queries, r.activityRecorder, input)
}

// AddMemberTx adds a member in a caller-owned transaction without constructing
// another repository inside that transaction.
func AddMemberTx(ctx context.Context, queries *sqlc.Queries, activityRecorder ActivityRecorder, input domaingroup.MemberAdd) (domaingroup.Group, error) {
	if err := lockGroupTx(ctx, queries, input.GroupID); err != nil {
		return domaingroup.Group{}, err
	}
	current, err := loadGroupTx(ctx, queries, input.GroupID)
	if err != nil {
		return domaingroup.Group{}, err
	}
	if current.IsMember(input.Person.ID) {
		return domaingroup.Group{}, domaingroup.ErrAlreadyMember
	}

	newWeight, changedFields := newMemberWeight(current)
	if _, err := queries.AddGroupMember(ctx, sqlc.AddGroupMemberParams{
		GroupID:       pgtypeUUID(input.GroupID),
		UserID:        pgtypeUUID(input.Person.ID),
		DefaultWeight: pgtypeInt4Ptr(newWeight),
		JoinedAt:      pgtypeTimestamptz(input.JoinedAt),
	}); err != nil {
		return domaingroup.Group{}, err
	}
	if err := queries.AddGroupFriendships(ctx, pgtypeUUID(input.GroupID)); err != nil {
		return domaingroup.Group{}, err
	}

	payload := domainactivity.Payload{
		GroupName:       current.Name,
		SubjectPersonID: &input.Person.ID,
	}
	payload.ChangedFields = changedFields
	if err := recordGroupActivity(ctx, queries, activityRecorder, current, input.ActorUserID, input.ViaAgent, domainactivity.KindMemberAdded, payload, input.JoinedAt); err != nil {
		return domaingroup.Group{}, err
	}

	return loadGroupTx(ctx, queries, input.GroupID)
}

func (r *GroupRepositoryImpl) RemoveMember(ctx context.Context, input domaingroup.MemberRemove) (domaingroup.Group, error) {
	var updated domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		current, err := loadGroupTx(ctx, queries, input.GroupID)
		if err != nil {
			return err
		}

		rows, err := queries.RemoveGroupMember(ctx, sqlc.RemoveGroupMemberParams{
			GroupID:   pgtypeUUID(input.GroupID),
			UserID:    pgtypeUUID(input.Person.ID),
			RemovedAt: pgtypeTimestamptz(input.RemovedAt),
		})
		if err != nil {
			return err
		}
		if rows == 0 {
			return domaingroup.ErrMemberNotFound
		}

		subjectID := input.Person.ID
		if err := r.record(ctx, queries, current, input.ActorUserID, input.ViaAgent, domainactivity.KindMemberRemoved, domainactivity.Payload{
			GroupName:       current.Name,
			SubjectPersonID: &subjectID,
		}, input.RemovedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, input.GroupID)
		if err != nil {
			return err
		}
		updated = loaded

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("remove group member: %w", txErr)
	}

	return updated, nil
}

// Join adds the caller through an invite link. Joining a group they already
// belong to returns the group without writing anything.
// Join adds the person under the group lock and reports whether this call
// committed the addition: a repeat join by an existing member is a no-op and
// reports false.
func (r *GroupRepositoryImpl) Join(ctx context.Context, input domaingroup.Join) (domaingroup.Group, bool, error) {
	var joined domaingroup.Group
	didJoin := false

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := lockGroupTx(ctx, queries, input.GroupID); err != nil {
			return err
		}

		current, err := loadGroupTx(ctx, queries, input.GroupID)
		if err != nil {
			return err
		}

		if current.IsMember(input.Person.ID) {
			joined = current
			return nil
		}

		newWeight, changedFields := newMemberWeight(current)
		if _, err := queries.AddGroupMember(ctx, sqlc.AddGroupMemberParams{
			GroupID:       pgtypeUUID(input.GroupID),
			UserID:        pgtypeUUID(input.Person.ID),
			DefaultWeight: pgtypeInt4Ptr(newWeight),
			JoinedAt:      pgtypeTimestamptz(input.JoinedAt),
		}); err != nil {
			return err
		}

		if err := queries.AddGroupFriendships(ctx, pgtypeUUID(input.GroupID)); err != nil {
			return err
		}

		if err := r.record(ctx, queries, current, input.ActorUserID, input.ViaAgent, domainactivity.KindMemberJoined, domainactivity.Payload{
			GroupName:     current.Name,
			ChangedFields: changedFields,
		}, input.JoinedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, input.GroupID)
		if err != nil {
			return err
		}
		joined = loaded
		didJoin = true

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, false, fmt.Errorf("join group: %w", txErr)
	}

	return joined, didJoin, nil
}

// ClaimPlaceholder re-points every row that references a name-only placeholder
// to the claimer, then deletes the placeholder, in one transaction. It refuses
// to merge when the two people appear in the same expense or when the claimer
// already belongs to the group.
func (r *GroupRepositoryImpl) ClaimPlaceholder(ctx context.Context, input domaingroup.Claim) (domaingroup.Group, error) {
	var claimed domaingroup.Group

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := lockGroupTx(ctx, queries, input.GroupID); err != nil {
			return err
		}

		current, err := loadGroupTx(ctx, queries, input.GroupID)
		if err != nil {
			return err
		}

		// The group lock comes first, then the row this claim deletes. A
		// concurrent sign-in cannot attach an identity after this point without
		// waiting for the deletion; the fresh read below sees the winner.
		if _, err := queries.LockUserForDelete(ctx, pgtypeUUID(input.PlaceholderID)); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domaingroup.ErrClaimNotAllowed
			}

			return err
		}

		if _, err := queries.GetClaimablePlaceholder(ctx, sqlc.GetClaimablePlaceholderParams{
			GroupID:  pgtypeUUID(input.GroupID),
			PersonID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return domaingroup.ErrClaimNotAllowed
			}

			return err
		}

		alreadyMember, err := queries.IsGroupMember(ctx, sqlc.IsGroupMemberParams{
			GroupID: pgtypeUUID(input.GroupID),
			UserID:  pgtypeUUID(input.ClaimerID),
		})
		if err != nil {
			return err
		}
		if alreadyMember {
			return domaingroup.ErrClaimAlreadyMember
		}

		overlaps, err := queries.CountClaimExpenseOverlaps(ctx, sqlc.CountClaimExpenseOverlapsParams{
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
			ClaimerID:     pgtypeUUID(input.ClaimerID),
		})
		if err != nil {
			return err
		}
		if overlaps > 0 {
			return domaingroup.ErrClaimExpenseConflict
		}

		if err := queries.ReactivateClaimedGroupMemberships(ctx, sqlc.ReactivateClaimedGroupMembershipsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.MoveGroupMemberships(ctx, sqlc.MoveGroupMembershipsParams{
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
			ClaimerID:     pgtypeUUID(input.ClaimerID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignGroupMemberships(ctx, sqlc.ReassignGroupMembershipsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.CopyPlaceholderFriendships(ctx, sqlc.CopyPlaceholderFriendshipsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.DeletePlaceholderFriendships(ctx, pgtypeUUID(input.PlaceholderID)); err != nil {
			return err
		}
		if err := queries.ReassignExpensePayers(ctx, sqlc.ReassignExpensePayersParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignExpenseShares(ctx, sqlc.ReassignExpenseSharesParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignExpenseItemAssignees(ctx, sqlc.ReassignExpenseItemAssigneesParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignExpenseComments(ctx, sqlc.ReassignExpenseCommentsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.MoveActivityRecipients(ctx, sqlc.MoveActivityRecipientsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignActivityRecipients(ctx, sqlc.ReassignActivityRecipientsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignActivityActors(ctx, sqlc.ReassignActivityActorsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignActivitySubjectPeople(ctx, sqlc.ReassignActivitySubjectPeopleParams{
			ClaimerID:     input.ClaimerID.String(),
			PlaceholderID: input.PlaceholderID.String(),
		}); err != nil {
			return err
		}
		if err := queries.ReassignCreatedPeople(ctx, sqlc.ReassignCreatedPeopleParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := queries.DeleteClaimedConversions(ctx, sqlc.DeleteClaimedConversionsParams{
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
			ClaimerID:     pgtypeUUID(input.ClaimerID),
		}); err != nil {
			return err
		}
		if err := queries.ReassignClaimedConversions(ctx, sqlc.ReassignClaimedConversionsParams{
			ClaimerID:     pgtypeUUID(input.ClaimerID),
			PlaceholderID: pgtypeUUID(input.PlaceholderID),
		}); err != nil {
			return err
		}
		if err := reassignConversionLegs(ctx, queries, input.ClaimerID, input.PlaceholderID); err != nil {
			return err
		}

		deleted, err := queries.DeletePlaceholderUser(ctx, pgtypeUUID(input.PlaceholderID))
		if err != nil {
			return err
		}
		if deleted == 0 {
			return domaingroup.ErrClaimNotAllowed
		}

		if err := queries.AddGroupFriendships(ctx, pgtypeUUID(input.GroupID)); err != nil {
			return err
		}

		// The placeholder row is gone by now; the person who remains is the claimer.
		subjectID := input.ClaimerID
		if err := r.record(ctx, queries, current, input.ActorUserID, input.ViaAgent, domainactivity.KindPlaceholderClaimed, domainactivity.Payload{
			GroupName:       current.Name,
			SubjectPersonID: &subjectID,
		}, input.ClaimedAt); err != nil {
			return err
		}

		loaded, err := loadGroupTx(ctx, queries, input.GroupID)
		if err != nil {
			return err
		}
		claimed = loaded

		return nil
	})
	if txErr != nil {
		return domaingroup.Group{}, fmt.Errorf("claim placeholder: %w", txErr)
	}

	return claimed, nil
}

// reassignConversionLegs names the claimer in every conversion snapshot that
// mentions the placeholder, so the detail, its undo and its restore keep
// showing the people who hold the balances.
func reassignConversionLegs(ctx context.Context, queries *sqlc.Queries, claimerID, placeholderID uuid.UUID) error {
	rows, err := queries.ListConversionLegsForPerson(ctx, placeholderID.String())
	if err != nil {
		return err
	}
	for _, row := range rows {
		legs, unmarshalErr := domainconversion.UnmarshalLegs(row.Legs)
		if unmarshalErr != nil {
			return unmarshalErr
		}
		snapshot, marshalErr := domainconversion.MarshalLegs(domainconversion.RenameLegsPerson(legs, placeholderID, claimerID))
		if marshalErr != nil {
			return marshalErr
		}
		if err := queries.SetConversionLegs(ctx, sqlc.SetConversionLegsParams{
			Legs: snapshot,
			ID:   row.ID,
		}); err != nil {
			return err
		}
	}

	return nil
}

func (r *GroupRepositoryImpl) IsMember(ctx context.Context, groupID, userID uuid.UUID) (bool, error) {
	member, err := r.queries.IsGroupMember(ctx, sqlc.IsGroupMemberParams{
		GroupID: pgtypeUUID(groupID),
		UserID:  pgtypeUUID(userID),
	})
	if err != nil {
		return false, fmt.Errorf("is group member: %w", err)
	}

	return member, nil
}

func (r *GroupRepositoryImpl) ListClaimablePlaceholders(ctx context.Context, groupID uuid.UUID) ([]domainuser.User, error) {
	rows, err := r.queries.ListNameOnlyPlaceholders(ctx, pgtypeUUID(groupID))
	if err != nil {
		return nil, fmt.Errorf("list claimable placeholders: %w", err)
	}

	people := make([]domainuser.User, 0, len(rows))
	for _, row := range rows {
		people = append(people, domainuser.User{
			ID:              uuidFromPgtype(row.ID),
			HasIdentity:     row.HasIdentity,
			Email:           textFromPgtype(row.Email),
			Name:            row.Name,
			AvatarURL:       row.AvatarUrl,
			DefaultCurrency: row.DefaultCurrency,
			CreatedByUserID: uuidFromPgtype(row.CreatedByUserID),
			CreatedAt:       timeFromPgtype(row.CreatedAt),
			UpdatedAt:       timeFromPgtype(row.UpdatedAt),
			DeletedAt:       timeFromPgtype(row.DeletedAt),
		})
	}

	return people, nil
}

func (r *GroupRepositoryImpl) record(ctx context.Context, queries *sqlc.Queries, group domaingroup.Group, actorID uuid.UUID, viaAgent bool, kind domainactivity.Kind, payload domainactivity.Payload, createdAt time.Time) error {
	return recordGroupActivity(ctx, queries, r.activityRecorder, group, actorID, viaAgent, kind, payload, createdAt)
}

func recordGroupActivity(ctx context.Context, queries *sqlc.Queries, activityRecorder ActivityRecorder, group domaingroup.Group, actorID uuid.UUID, viaAgent bool, kind domainactivity.Kind, payload domainactivity.Payload, createdAt time.Time) error {
	recipientRows, err := queries.ListGroupMemberIDs(ctx, pgtypeUUID(group.ID))
	if err != nil {
		return err
	}
	recipients := make([]uuid.UUID, 0, len(recipientRows))
	for _, row := range recipientRows {
		recipients = append(recipients, uuidFromPgtype(row))
	}

	activityID, err := uuid.NewV7()
	if err != nil {
		return fmt.Errorf("new activity id: %w", err)
	}

	if _, err := activityRecorder.RecordTx(ctx, queries, domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: actorID,
		ViaAgent:    viaAgent,
		Kind:        kind,
		GroupID:     group.ID,
		Payload:     payload,
		Recipients:  recipients,
		CreatedAt:   createdAt,
	}); err != nil {
		return err
	}

	return nil
}

// lockGroupTx holds the group row until the transaction ends. Account deletion
// takes the same lock before it decides the group is empty, so a member who joins
// while a person deletes either lands first (the group stays) or finds it gone.
func lockGroupTx(ctx context.Context, queries *sqlc.Queries, groupID uuid.UUID) error {
	if _, err := queries.LockGroup(ctx, pgtypeUUID(groupID)); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domaingroup.ErrGroupNotFound
		}

		return err
	}

	return nil
}

func loadGroupTx(ctx context.Context, queries *sqlc.Queries, groupID uuid.UUID) (domaingroup.Group, error) {
	row, err := queries.GetGroup(ctx, pgtypeUUID(groupID))
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return domaingroup.Group{}, domaingroup.ErrGroupNotFound
		}

		return domaingroup.Group{}, err
	}

	members, err := queries.ListGroupMembers(ctx, pgtypeUUID(groupID))
	if err != nil {
		return domaingroup.Group{}, err
	}

	group := toDomainGroup(row)
	group.Members = toDomainMembers(members)

	return group, nil
}

func toDomainMembers(rows []sqlc.ListGroupMembersRow) []domaingroup.Member {
	members := make([]domaingroup.Member, 0, len(rows))
	for _, row := range rows {
		members = append(members, toDomainMember(row))
	}

	return members
}
