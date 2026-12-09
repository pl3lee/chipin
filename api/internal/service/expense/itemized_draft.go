package expense

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type ItemizedDraftRepository interface {
	CreateItemizedDraft(context.Context, uuid.UUID, uuid.UUID, func([]domainuser.User) (domainexpense.ItemizedDraftRecord, error)) (domainexpense.ItemizedDraftRecord, error)
	ListItemizedDrafts(context.Context, uuid.UUID, uuid.UUID) ([]domainexpense.ItemizedDraftRecord, error)
	GetItemizedDraft(context.Context, uuid.UUID, uuid.UUID, uuid.UUID) (domainexpense.ItemizedDraftRecord, error)
	ChangeItemizedDraft(context.Context, uuid.UUID, uuid.UUID, uuid.UUID, func(*domainexpense.ItemizedDraftRecord, []domainuser.User) (domainexpense.Expense, domainactivity.NewActivity, error)) (domainexpense.ItemizedDraftRecord, error)
}

type ItemizedDraftServiceImpl struct {
	repository ItemizedDraftRepository
}

func NewItemizedDraftService(repository ItemizedDraftRepository) *ItemizedDraftServiceImpl {
	return &ItemizedDraftServiceImpl{repository: repository}
}

type DraftWriteInput struct {
	Actor    domainuser.User
	ViaAgent bool
	Details  domainexpense.ItemizedDraftInput
}

type DraftAccess struct {
	ActorID uuid.UUID
	GroupID uuid.UUID
	DraftID uuid.UUID
}

func (s *ItemizedDraftServiceImpl) Create(ctx context.Context, input DraftWriteInput) (domainexpense.ItemizedDraftRecord, error) {
	return s.repository.CreateItemizedDraft(ctx, input.Details.GroupID, input.Actor.ID, func(roster []domainuser.User) (domainexpense.ItemizedDraftRecord, error) {
		id, err := uuid.NewV7()
		if err != nil {
			return domainexpense.ItemizedDraftRecord{}, fmt.Errorf("new draft id: %w", err)
		}
		draft, err := validateDraft(input.Details, input.Actor.ID, roster)
		if err != nil {
			return domainexpense.ItemizedDraftRecord{}, err
		}
		return domainexpense.ItemizedDraftRecord{ID: id, CreatorID: input.Actor.ID, ViaAgent: input.ViaAgent, Draft: draft}, nil
	})
}

func (s *ItemizedDraftServiceImpl) List(ctx context.Context, groupID, actorID uuid.UUID) ([]domainexpense.ItemizedDraftRecord, error) {
	return s.repository.ListItemizedDrafts(ctx, groupID, actorID)
}

func (s *ItemizedDraftServiceImpl) Get(ctx context.Context, access DraftAccess) (domainexpense.ItemizedDraftRecord, error) {
	return s.repository.GetItemizedDraft(ctx, access.GroupID, access.ActorID, access.DraftID)
}

func (s *ItemizedDraftServiceImpl) Update(ctx context.Context, access DraftAccess, input domainexpense.ItemizedDraftInput, revision int64) (domainexpense.ItemizedDraftRecord, error) {
	return s.change(ctx, access, func(record *domainexpense.ItemizedDraftRecord, roster []domainuser.User) error {
		if err := requireDraftCreator(*record, access.ActorID, revision); err != nil {
			return err
		}
		input.GroupID = access.GroupID
		draft, err := validateDraft(input, access.ActorID, roster)
		if err != nil {
			return err
		}
		previous := make(map[uuid.UUID]domainexpense.DraftItem, len(record.Draft.Items))
		for _, item := range record.Draft.Items {
			previous[item.ID] = item
		}
		for index, item := range draft.Items {
			old, exists := previous[item.ID]
			if !exists || item.Shared != old.Shared || item.Name != old.Name {
				continue
			}
			claims := make([]uuid.UUID, 0, len(old.PersonIDs))
			for _, personID := range old.PersonIDs {
				if slices.Contains(draft.ParticipantIDs, personID) {
					claims = append(claims, personID)
				}
			}
			if item.Shared {
				for _, personID := range draft.ParticipantIDs {
					if !slices.Contains(record.Draft.ParticipantIDs, personID) {
						claims = append(claims, personID)
					}
				}
			}
			draft.Items[index].PersonIDs = claims
		}
		draft.Revision = record.Draft.Revision + 1
		record.Draft = draft
		return nil
	})
}

func (s *ItemizedDraftServiceImpl) Cancel(ctx context.Context, access DraftAccess, revision int64) error {
	_, err := s.change(ctx, access, func(record *domainexpense.ItemizedDraftRecord, _ []domainuser.User) error {
		if err := requireDraftCreator(*record, access.ActorID, revision); err != nil {
			return err
		}
		record.Cancelled = true
		return nil
	})
	return err
}

func (s *ItemizedDraftServiceImpl) SetClaim(ctx context.Context, access DraftAccess, itemID, personID uuid.UUID, claimed bool) (domainexpense.ItemizedDraftRecord, error) {
	return s.change(ctx, access, func(record *domainexpense.ItemizedDraftRecord, roster []domainuser.User) error {
		if record.PostedExpenseID != uuid.Nil {
			return domainexpense.ErrDraftPosted
		}
		person, err := draftActor(*record, roster, access.ActorID, personID)
		if err != nil {
			return err
		}
		return record.Draft.SetClaim(person, itemID, claimed)
	})
}

func (s *ItemizedDraftServiceImpl) Confirm(ctx context.Context, access DraftAccess, personID uuid.UUID, revision int64) (domainexpense.ItemizedDraftRecord, error) {
	return s.change(ctx, access, func(record *domainexpense.ItemizedDraftRecord, roster []domainuser.User) error {
		person, err := draftActor(*record, roster, access.ActorID, personID)
		if err != nil {
			return err
		}
		if record.PostedExpenseID != uuid.Nil {
			return nil
		}
		return record.Draft.Confirm(person, revision)
	})
}

func (s *ItemizedDraftServiceImpl) Finish(ctx context.Context, access DraftAccess, actor domainuser.User, revision int64, viaAgent bool) (domainexpense.ItemizedDraftRecord, error) {
	return s.repository.ChangeItemizedDraft(ctx, access.GroupID, access.ActorID, access.DraftID, func(record *domainexpense.ItemizedDraftRecord, roster []domainuser.User) (domainexpense.Expense, domainactivity.NewActivity, error) {
		if record.CreatorID == access.ActorID && record.PostedExpenseID != uuid.Nil {
			return domainexpense.Expense{}, domainactivity.NewActivity{}, nil
		}
		if err := requireDraftCreator(*record, access.ActorID, revision); err != nil {
			return domainexpense.Expense{}, domainactivity.NewActivity{}, err
		}
		posting, err := record.Draft.PostingInput()
		if err != nil {
			return domainexpense.Expense{}, domainactivity.NewActivity{}, err
		}
		people, err := validateDraftRoster(record.Draft.ItemizedDraftInput, roster)
		if err != nil {
			return domainexpense.Expense{}, domainactivity.NewActivity{}, err
		}
		shares, err := posting.ComputedShares()
		if err != nil {
			return domainexpense.Expense{}, domainactivity.NewActivity{}, err
		}
		now := time.Now().UTC()
		posted, err := buildExpense(actor, posting, shares, people, now)
		if err != nil {
			return domainexpense.Expense{}, domainactivity.NewActivity{}, err
		}
		posted.CreatedBy = domainuser.User{ID: record.CreatorID}
		recipients := make([]uuid.UUID, 0, len(people))
		for _, member := range roster {
			if !member.IsDeleted() {
				recipients = append(recipients, member.ID)
			}
		}
		activity, err := newActivity(actor, viaAgent || record.ViaAgent, domainactivity.KindExpenseCreated, posted, recipients, nil, "", now)
		return posted, activity, err
	})
}

func (s *ItemizedDraftServiceImpl) change(ctx context.Context, access DraftAccess, apply func(*domainexpense.ItemizedDraftRecord, []domainuser.User) error) (domainexpense.ItemizedDraftRecord, error) {
	return s.repository.ChangeItemizedDraft(ctx, access.GroupID, access.ActorID, access.DraftID, func(record *domainexpense.ItemizedDraftRecord, roster []domainuser.User) (domainexpense.Expense, domainactivity.NewActivity, error) {
		return domainexpense.Expense{}, domainactivity.NewActivity{}, apply(record, roster)
	})
}

func validateDraft(input domainexpense.ItemizedDraftInput, actorID uuid.UUID, roster []domainuser.User) (domainexpense.ItemizedDraft, error) {
	input.Items = slices.Clone(input.Items)
	if input.ParticipantIDs == nil {
		for _, member := range roster {
			if !member.IsDeleted() {
				input.ParticipantIDs = append(input.ParticipantIDs, member.ID)
			}
		}
	}
	if len(input.Payers) == 0 {
		input.Payers = []domainexpense.Payer{{Person: domainuser.User{ID: actorID}, PaidMinor: input.TotalMinor}}
	}
	input.Payers = slices.Clone(input.Payers)
	for index, payer := range input.Payers {
		input.Payers[index].Person = domainuser.User{ID: payer.Person.ID}
	}
	for index, item := range input.Items {
		if item.ID == uuid.Nil {
			id, err := uuid.NewV7()
			if err != nil {
				return domainexpense.ItemizedDraft{}, fmt.Errorf("new draft item id: %w", err)
			}
			input.Items[index].ID = id
		}
	}
	if _, err := validateDraftRoster(input, roster); err != nil {
		return domainexpense.ItemizedDraft{}, err
	}
	return domainexpense.NewItemizedDraft(input)
}

func validateDraftRoster(input domainexpense.ItemizedDraftInput, roster []domainuser.User) (map[uuid.UUID]domainuser.User, error) {
	people := make(map[uuid.UUID]domainuser.User, len(roster))
	for _, member := range roster {
		if !member.IsDeleted() {
			people[member.ID] = member
		}
	}
	ids := slices.Clone(input.ParticipantIDs)
	for _, payer := range input.Payers {
		ids = append(ids, payer.Person.ID)
	}
	for _, id := range ids {
		if _, present := people[id]; !present {
			return nil, fmt.Errorf("%w: review the draft's participants and payers", domainexpense.ErrPersonNotInGroup)
		}
	}
	return people, nil
}

func draftActor(record domainexpense.ItemizedDraftRecord, roster []domainuser.User, actorID, personID uuid.UUID) (uuid.UUID, error) {
	if personID == uuid.Nil {
		personID = actorID
	}
	if !slices.Contains(record.Draft.ParticipantIDs, personID) {
		return uuid.Nil, domainexpense.ErrDraftNotParticipant
	}
	index := slices.IndexFunc(roster, func(member domainuser.User) bool { return member.ID == personID })
	if index < 0 || roster[index].IsDeleted() {
		return uuid.Nil, domainexpense.ErrPersonNotInGroup
	}
	if personID != actorID && (actorID != record.CreatorID || !roster[index].IsPlaceholder()) {
		return uuid.Nil, domainexpense.ErrDraftCreator
	}
	return personID, nil
}

func requireDraftCreator(record domainexpense.ItemizedDraftRecord, actorID uuid.UUID, revision int64) error {
	switch {
	case record.CreatorID != actorID:
		return domainexpense.ErrDraftCreator
	case record.PostedExpenseID != uuid.Nil:
		return domainexpense.ErrDraftPosted
	case record.Draft.Revision != revision:
		return domainexpense.ErrDraftRevision
	default:
		return nil
	}
}
