package people

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
)

type PeopleServiceImpl struct {
	personRepository PersonRepository
	groupRepository  GroupRepository
	activityRecorder ActivityRecorder
	balanceChecker   BalanceChecker
	now              func() time.Time
	newID            func() (uuid.UUID, error)
	blockChecker     BlockChecker
}

func NewPeopleService(
	personRepository PersonRepository,
	groupRepository GroupRepository,
	activityRecorder ActivityRecorder,
	balanceChecker BalanceChecker,
	blockChecker BlockChecker,
) *PeopleServiceImpl {
	return &PeopleServiceImpl{
		personRepository: personRepository,
		groupRepository:  groupRepository,
		activityRecorder: activityRecorder,
		balanceChecker:   balanceChecker,
		now:              func() time.Time { return time.Now().UTC() },
		newID:            uuid.NewV7,
		blockChecker:     blockChecker,
	}
}

func (s *PeopleServiceImpl) Search(ctx context.Context, input SearchPeopleInput) (SearchPeopleOutput, error) {
	people, err := s.personRepository.SearchPeople(ctx, input.UserID, strings.TrimSpace(input.Query))
	if err != nil {
		return SearchPeopleOutput{}, fmt.Errorf("search people: %w", err)
	}

	return SearchPeopleOutput{People: people}, nil
}

func (s *PeopleServiceImpl) ListKnownPeople(ctx context.Context, input ListKnownPeopleInput) (ListKnownPeopleOutput, error) {
	people, err := s.personRepository.ListKnownPeople(ctx, input.UserID)
	if err != nil {
		return ListKnownPeopleOutput{}, fmt.Errorf("list known people: %w", err)
	}

	return ListKnownPeopleOutput{People: people}, nil
}

func (s *PeopleServiceImpl) ListFriends(ctx context.Context, input ListFriendsInput) (ListFriendsOutput, error) {
	friends, err := s.personRepository.ListFriends(ctx, input.UserID)
	if err != nil {
		return ListFriendsOutput{}, fmt.Errorf("list friends: %w", err)
	}

	return ListFriendsOutput{Friends: friends}, nil
}

func (s *PeopleServiceImpl) AddFriend(ctx context.Context, input AddFriendInput) (AddFriendOutput, error) {
	name, err := domainperson.NormalizeName(input.Name)
	if err != nil {
		return AddFriendOutput{}, err
	}

	email := ""
	if input.Email != nil {
		email, err = domainperson.NormalizeEmail(*input.Email)
		if err != nil {
			return AddFriendOutput{}, err
		}
	}

	if email != "" {
		existing, findErr := s.personRepository.FindPersonByEmail(ctx, email)
		switch {
		case findErr == nil:
			if existing.ID == input.UserID {
				return AddFriendOutput{}, fmt.Errorf("add friend: %w", domainperson.ErrCannotFriendSelf)
			}
			if blockErr := s.ensureNotBlocked(ctx, input.UserID, existing.ID); blockErr != nil {
				return AddFriendOutput{}, blockErr
			}
			if friendErr := s.personRepository.AddFriend(ctx, input.UserID, existing.ID); friendErr != nil {
				return AddFriendOutput{}, fmt.Errorf("add friend: %w", friendErr)
			}

			return AddFriendOutput{Person: existing}, nil
		case errors.Is(findErr, domainuser.ErrUserNotFound):
		default:
			return AddFriendOutput{}, fmt.Errorf("find person by email: %w", findErr)
		}
	}

	newID, err := s.newID()
	if err != nil {
		return AddFriendOutput{}, fmt.Errorf("new person id: %w", err)
	}
	now := s.now()
	person := domainuser.User{
		ID:              newID,
		Email:           email,
		Name:            moderation.Mask(ctx, moderation.DisplayName, name),
		DefaultCurrency: domainuser.DefaultCurrency,
		CreatedByUserID: input.UserID,
		CreatedAt:       now,
		UpdatedAt:       now,
	}
	created, createErr := s.personRepository.CreatePerson(ctx, person)
	if createErr != nil {
		if errors.Is(createErr, domainuser.ErrUserAlreadyExists) && email != "" {
			existing, findErr := s.personRepository.FindPersonByEmail(ctx, email)
			if findErr != nil {
				return AddFriendOutput{}, fmt.Errorf("find person by email: %w", findErr)
			}
			if blockErr := s.ensureNotBlocked(ctx, input.UserID, existing.ID); blockErr != nil {
				return AddFriendOutput{}, blockErr
			}
			if friendErr := s.personRepository.AddFriend(ctx, input.UserID, existing.ID); friendErr != nil {
				return AddFriendOutput{}, fmt.Errorf("add friend: %w", friendErr)
			}

			return AddFriendOutput{Person: existing}, nil
		}

		return AddFriendOutput{}, fmt.Errorf("create person: %w", createErr)
	}

	if friendErr := s.personRepository.AddFriend(ctx, input.UserID, created.ID); friendErr != nil {
		return AddFriendOutput{}, fmt.Errorf("add friend: %w", friendErr)
	}

	return AddFriendOutput{Person: created}, nil
}

// RemoveFriend removes the explicit friendship once the balance with the
// person is zero; shared groups stay untouched.
func (s *PeopleServiceImpl) RemoveFriend(ctx context.Context, input RemoveFriendInput) error {
	person, err := s.personRepository.GetPerson(ctx, input.PersonID)
	if err != nil {
		return fmt.Errorf("get person: %w", err)
	}

	if person.ID == input.UserID {
		return fmt.Errorf("remove friend: %w", domainperson.ErrCannotFriendSelf)
	}

	friends, err := s.personRepository.IsFriend(ctx, input.UserID, person.ID)
	if err != nil {
		return fmt.Errorf("is friend: %w", err)
	}
	if !friends {
		return nil
	}

	settled, err := s.balanceChecker.IsFriendSettled(ctx, input.UserID, person.ID)
	if err != nil {
		return fmt.Errorf("check friend balance: %w", err)
	}
	if !settled {
		detail, detailErr := s.friendBalanceDetail(ctx, input.UserID, person)
		if detailErr != nil {
			return fmt.Errorf("remove friend: %w", detailErr)
		}

		return &BalanceNotSettledError{Detail: detail}
	}

	if err := s.personRepository.DeleteFriend(ctx, input.UserID, person.ID); err != nil {
		return fmt.Errorf("remove friend: %w", err)
	}

	return nil
}

// UpdatePerson edits a placeholder the caller knows.
func (s *PeopleServiceImpl) UpdatePerson(ctx context.Context, input UpdatePersonInput) (UpdatePersonOutput, error) {
	person, err := s.personRepository.GetPerson(ctx, input.PersonID)
	if err != nil {
		return UpdatePersonOutput{}, fmt.Errorf("get person: %w", err)
	}

	known, err := s.personRepository.IsKnownPerson(ctx, input.UserID, person.ID)
	if err != nil {
		return UpdatePersonOutput{}, fmt.Errorf("is known person: %w", err)
	}
	if !known {
		return UpdatePersonOutput{}, fmt.Errorf("update person: %w", domainuser.ErrUserNotFound)
	}
	if !person.IsPlaceholder() {
		return UpdatePersonOutput{}, fmt.Errorf("update person: %w", domainperson.ErrPlaceholderOnly)
	}

	if input.Name != nil {
		name, nameErr := domainperson.NormalizeName(*input.Name)
		if nameErr != nil {
			return UpdatePersonOutput{}, nameErr
		}
		if name != person.Name {
			person.Name = moderation.Mask(ctx, moderation.DisplayName, name)
		}
	}

	if input.Email != nil {
		email, emailErr := domainperson.NormalizeEmail(*input.Email)
		if emailErr != nil {
			return UpdatePersonOutput{}, emailErr
		}
		if email != "" {
			existing, findErr := s.personRepository.FindPersonByEmail(ctx, email)
			switch {
			case findErr == nil && existing.ID != person.ID:
				return UpdatePersonOutput{}, fmt.Errorf("update person: %w", domainperson.ErrEmailInUse)
			case findErr == nil || errors.Is(findErr, domainuser.ErrUserNotFound):
			default:
				return UpdatePersonOutput{}, fmt.Errorf("find person by email: %w", findErr)
			}
		}
		person.Email = email
	}

	person.UpdatedAt = s.now()
	updated, updateErr := s.personRepository.UpdatePerson(ctx, person)
	if updateErr != nil {
		if errors.Is(updateErr, domainuser.ErrUserAlreadyExists) {
			return UpdatePersonOutput{}, fmt.Errorf("update person: %w", domainperson.ErrEmailInUse)
		}

		return UpdatePersonOutput{}, fmt.Errorf("update person: %w", updateErr)
	}

	return UpdatePersonOutput{Person: updated}, nil
}

// SendReminder records reminder_sent for the reminded person. A group reminder
// requires both people to be current members; a friend reminder requires the
// friendship. The recipient must owe the sender in the selected scope.
func (s *PeopleServiceImpl) SendReminder(ctx context.Context, input SendReminderInput) error {
	if input.PersonID == input.UserID {
		return fmt.Errorf("send reminder: %w", domainperson.ErrCannotRemindSelf)
	}

	person, err := s.personRepository.GetPerson(ctx, input.PersonID)
	if err != nil {
		return fmt.Errorf("get person: %w", err)
	}
	if person.IsDeleted() {
		return fmt.Errorf("send reminder: %w", domainuser.ErrPersonDeleted)
	}

	payload := domainactivity.Payload{
		SubjectPersonID: &person.ID,
	}

	if input.GroupID != uuid.Nil {
		group, groupErr := s.groupRepository.GetGroup(ctx, input.GroupID)
		if groupErr != nil {
			return fmt.Errorf("get group: %w", groupErr)
		}
		if !group.IsMember(input.UserID) || !group.IsMember(person.ID) {
			return fmt.Errorf("send reminder: %w", domaingroup.ErrGroupNotFound)
		}
		payload.GroupName = group.Name
	} else {
		friends, friendErr := s.personRepository.IsFriend(ctx, input.UserID, person.ID)
		if friendErr != nil {
			return fmt.Errorf("is friend: %w", friendErr)
		}
		if !friends {
			return fmt.Errorf("send reminder: %w", domainperson.ErrFriendNotFound)
		}
	}

	owes, err := s.recipientOwesSender(ctx, input)
	if err != nil {
		return fmt.Errorf("check reminder balance: %w", err)
	}
	if !owes {
		return fmt.Errorf("send reminder: %w", domainperson.ErrNoDebtToRemind)
	}

	activityID, err := s.newID()
	if err != nil {
		return fmt.Errorf("new activity id: %w", err)
	}

	_, recordErr := s.activityRecorder.Record(ctx, domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: input.UserID,
		ViaAgent:    input.ViaAgent,
		Kind:        domainactivity.KindReminderSent,
		GroupID:     input.GroupID,
		Payload:     payload,
		Recipients:  []uuid.UUID{person.ID},
		CreatedAt:   s.now(),
	})
	if recordErr != nil {
		return fmt.Errorf("record reminder: %w", recordErr)
	}

	return nil
}

func (s *PeopleServiceImpl) recipientOwesSender(ctx context.Context, input SendReminderInput) (bool, error) {
	if input.GroupID != uuid.Nil {
		balances, err := s.balanceChecker.GetGroupBalances(ctx, balanceservice.GroupBalancesInput{
			GroupID: input.GroupID, ViewerID: input.UserID,
		})
		if err != nil {
			return false, err
		}
		return slices.ContainsFunc(balances.Debts, func(debt balanceservice.Debt) bool {
			return debt.From.ID == input.PersonID && debt.To.ID == input.UserID && debt.AmountMinor > 0
		}), nil
	}

	balance, err := s.balanceChecker.GetFriendBalance(ctx, balanceservice.FriendBalanceInput{
		Me: input.UserID, Other: input.PersonID,
	})
	if err != nil {
		return false, err
	}
	return slices.ContainsFunc(balance.Balances, func(amount money.Money) bool {
		return amount.AmountMinor > 0
	}), nil
}

func (s *PeopleServiceImpl) ensureNotBlocked(ctx context.Context, a, b uuid.UUID) error {
	blocked, err := s.blockChecker.IsBlocked(ctx, a, b)
	if err != nil {
		return fmt.Errorf("check person block: %w", err)
	}
	if blocked {
		return domainblock.ErrPersonBlocked
	}
	return nil
}
