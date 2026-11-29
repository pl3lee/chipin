package conversion

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/service/rates"
)

type ConversionServiceImpl struct {
	entryRepository      LedgerEntryRepository
	conversionRepository ConversionRepository
	fxGateway            FXGateway
	now                  func() time.Time
}

func NewConversionService(entryRepository LedgerEntryRepository, conversionRepository ConversionRepository, fxGateway FXGateway) *ConversionServiceImpl {
	return &ConversionServiceImpl{
		entryRepository:      entryRepository,
		conversionRepository: conversionRepository,
		fxGateway:            fxGateway,
		now:                  func() time.Time { return time.Now().UTC() },
	}
}

func (s *ConversionServiceImpl) Preview(ctx context.Context, input Input) (PreviewOutput, error) {
	loaded, err := s.loadScope(ctx, input.Actor, input.GroupID, input.PersonID)
	if err != nil {
		return PreviewOutput{}, err
	}
	planned, err := s.plan(ctx, rates.NewCache(s.fxGateway), loaded, input.Currency)
	if err != nil {
		return PreviewOutput{}, err
	}
	legs, err := s.legs(ctx, planned.Legs)
	if err != nil {
		return PreviewOutput{}, err
	}

	return PreviewOutput{Currency: planned.Target, RatesDate: planned.Table.Date, Legs: legs}, nil
}

func (s *ConversionServiceImpl) Create(ctx context.Context, input Input) (Conversion, error) {
	now := s.now()
	loaded, err := s.loadScope(ctx, input.Actor, input.GroupID, input.PersonID)
	if err != nil {
		return Conversion{}, err
	}
	planned, err := s.plan(ctx, rates.NewCache(s.fxGateway), loaded, input.Currency)
	if err != nil {
		return Conversion{}, err
	}
	conversionID, err := uuid.NewV7()
	if err != nil {
		return Conversion{}, fmt.Errorf("new conversion id: %w", err)
	}
	activityID, err := uuid.NewV7()
	if err != nil {
		return Conversion{}, fmt.Errorf("new activity id: %w", err)
	}
	entries, primaryID, err := conversionLegs(loaded, planned, input.Actor, conversionID, now)
	if err != nil {
		return Conversion{}, err
	}
	stored, err := s.conversionRepository.CreateConversion(ctx, domainconversion.Conversion{
		ID:               conversionID,
		Scope:            loaded.kind,
		GroupID:          loaded.groupID,
		PersonIDs:        loaded.personIDs,
		Target:           planned.Target,
		Table:            planned.Table,
		PrimaryExpenseID: primaryID,
		Legs:             planned.Legs,
		CreatedBy:        input.Actor,
		CreatedAt:        now,
	}, entries, conversionActivity(activityID, input, loaded, planned, primaryID, now))
	if err != nil {
		return Conversion{}, err
	}

	return s.present(ctx, stored)
}

func (s *ConversionServiceImpl) Get(ctx context.Context, input GetInput) (Conversion, error) {
	stored, err := s.load(ctx, input.Actor, input.ConversionID)
	if err != nil {
		return Conversion{}, err
	}

	return s.present(ctx, stored)
}

func (s *ConversionServiceImpl) Delete(ctx context.Context, input DeleteInput) (Conversion, error) {
	stored, err := s.load(ctx, input.Actor, input.ConversionID)
	if err != nil {
		return Conversion{}, err
	}
	if !stored.DeletedAt.IsZero() {
		return Conversion{}, domainconversion.ErrConversionDeleted
	}
	now := s.now()
	record, err := deletionActivity(input, stored, domainactivity.KindConversionDeleted, now)
	if err != nil {
		return Conversion{}, err
	}
	updated, err := s.conversionRepository.SetConversionDeleted(ctx, domainconversion.Deletion{
		ActorUserID:  input.Actor.ID,
		ConversionID: stored.ID,
		Deleted:      true,
		DeletedAt:    now,
		UpdatedAt:    now,
	}, record)
	if err != nil {
		return Conversion{}, fmt.Errorf("delete conversion: %w", err)
	}

	return s.present(ctx, updated)
}

func (s *ConversionServiceImpl) Restore(ctx context.Context, input DeleteInput) (Conversion, error) {
	stored, err := s.load(ctx, input.Actor, input.ConversionID)
	if err != nil {
		return Conversion{}, err
	}
	if stored.DeletedAt.IsZero() {
		return s.present(ctx, stored)
	}
	now := s.now()
	record, err := deletionActivity(input, stored, domainactivity.KindConversionRestored, now)
	if err != nil {
		return Conversion{}, err
	}
	updated, err := s.conversionRepository.SetConversionDeleted(ctx, domainconversion.Deletion{
		ActorUserID:  input.Actor.ID,
		ConversionID: stored.ID,
		UpdatedAt:    now,
	}, record)
	if err != nil {
		return Conversion{}, fmt.Errorf("restore conversion: %w", err)
	}

	return s.present(ctx, updated)
}

// scope is one conversion's view of the ledger: the group or the friend pair,
// the people allowed to act on it and every net it moves.
type scope struct {
	kind      domainconversion.Scope
	groupID   uuid.UUID
	personIDs []uuid.UUID
	nets      map[money.Currency]map[uuid.UUID]int64
}

func (s *ConversionServiceImpl) loadScope(ctx context.Context, actor domainuser.User, groupID, personID uuid.UUID) (scope, error) {
	switch {
	case groupID != uuid.Nil && personID != uuid.Nil:
		return scope{}, domainconversion.ErrInvalidScope
	case groupID != uuid.Nil:
		return s.groupScope(ctx, actor, groupID)
	case personID != uuid.Nil:
		return s.directScope(ctx, actor, personID)
	default:
		return scope{}, domainconversion.ErrInvalidScope
	}
}

func (s *ConversionServiceImpl) groupScope(ctx context.Context, actor domainuser.User, groupID uuid.UUID) (scope, error) {
	if _, err := s.entryRepository.GetGroup(ctx, groupID); err != nil {
		return scope{}, fmt.Errorf("get group: %w", err)
	}
	members, err := s.entryRepository.ListGroupMembers(ctx, groupID)
	if err != nil {
		return scope{}, fmt.Errorf("list group members: %w", err)
	}
	if !containsPerson(members, actor.ID) {
		return scope{}, fmt.Errorf("convert group: %w", domaingroup.ErrGroupNotFound)
	}
	entries, err := s.entryRepository.ListEntriesByGroup(ctx, groupID)
	if err != nil {
		return scope{}, fmt.Errorf("list group entries: %w", err)
	}
	nets, err := groupNets(entries)
	if err != nil {
		return scope{}, err
	}

	return scope{kind: domainconversion.ScopeGroup, groupID: groupID, nets: nets}, nil
}

func (s *ConversionServiceImpl) directScope(ctx context.Context, actor domainuser.User, personID uuid.UUID) (scope, error) {
	if _, err := s.entryRepository.GetPerson(ctx, personID); err != nil {
		return scope{}, fmt.Errorf("get person: %w", err)
	}
	friends, err := s.entryRepository.ListFriends(ctx, actor.ID)
	if err != nil {
		return scope{}, fmt.Errorf("list friends: %w", err)
	}
	if !containsPerson(friends, personID) {
		return scope{}, fmt.Errorf("convert with friend: %w", domainuser.ErrUserNotFound)
	}
	entries, err := s.entryRepository.ListEntriesForPerson(ctx, actor.ID)
	if err != nil {
		return scope{}, fmt.Errorf("list entries for person: %w", err)
	}
	direct := make([]domainbalance.Entry, 0, len(entries))
	for _, entry := range entries {
		if entry.GroupID == uuid.Nil {
			direct = append(direct, entry)
		}
	}
	personIDs := []uuid.UUID{actor.ID, personID}
	slices.SortFunc(personIDs, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})

	return scope{
		kind:      domainconversion.ScopeDirect,
		personIDs: personIDs,
		nets:      directNets(actor.ID, personID, direct),
	}, nil
}

func (s *ConversionServiceImpl) plan(ctx context.Context, cache *rates.Cache, loaded scope, target money.Currency) (domainconversion.Result, error) {
	if !target.Valid() {
		return domainconversion.Result{}, fmt.Errorf("%w: %q", domainconversion.ErrInvalidTarget, target)
	}
	tables := make(map[money.Currency]domainfx.Rates, len(loaded.nets))
	for currency, byPerson := range loaded.nets {
		if currency == target || !hasAmount(byPerson) {
			continue
		}
		table, err := cache.Table(ctx, currency)
		if err != nil {
			return domainconversion.Result{}, fmt.Errorf("%w: %s to %s: %v", domainconversion.ErrRatesUnavailable, currency, target, err)
		}
		tables[currency] = table
	}
	planned, err := domainconversion.Plan(loaded.nets, target, tables)
	if err != nil {
		if errors.Is(err, domainfx.ErrRateNotFound) || errors.Is(err, domainfx.ErrInvalidRate) {
			return domainconversion.Result{}, fmt.Errorf("%w: %v", domainconversion.ErrRatesUnavailable, err)
		}
		return domainconversion.Result{}, err
	}

	return planned, nil
}

func (s *ConversionServiceImpl) load(ctx context.Context, actor domainuser.User, conversionID uuid.UUID) (domainconversion.Conversion, error) {
	stored, err := s.conversionRepository.GetConversion(ctx, conversionID)
	if err != nil {
		return domainconversion.Conversion{}, err
	}
	if err := s.authorize(ctx, actor, stored); err != nil {
		return domainconversion.Conversion{}, err
	}

	return stored, nil
}

// authorize applies the access rule of recording a payment in the same scope:
// a current member for a group, one of the two people for a direct friendship.
func (s *ConversionServiceImpl) authorize(ctx context.Context, actor domainuser.User, stored domainconversion.Conversion) error {
	if stored.Scope != domainconversion.ScopeGroup {
		if !slices.Contains(stored.PersonIDs, actor.ID) {
			return domainconversion.ErrConversionNotFound
		}
		return nil
	}
	members, err := s.entryRepository.ListGroupMembers(ctx, stored.GroupID)
	if err != nil {
		return fmt.Errorf("list group members: %w", err)
	}
	if !containsPerson(members, actor.ID) {
		return fmt.Errorf("view conversion: %w", domaingroup.ErrGroupNotFound)
	}

	return nil
}

func (s *ConversionServiceImpl) present(ctx context.Context, stored domainconversion.Conversion) (Conversion, error) {
	legs, err := s.legs(ctx, stored.Legs)
	if err != nil {
		return Conversion{}, err
	}
	creator, err := s.person(ctx, stored.CreatedBy.ID)
	if err != nil {
		return Conversion{}, err
	}

	return Conversion{
		ID:        stored.ID,
		Scope:     stored.Scope,
		GroupID:   stored.GroupID,
		Currency:  stored.Target,
		RatesDate: stored.Table.Date,
		Legs:      legs,
		CreatedBy: creator,
		CreatedAt: stored.CreatedAt,
		DeletedAt: stored.DeletedAt,
	}, nil
}

func (s *ConversionServiceImpl) legs(ctx context.Context, planned []domainconversion.Leg) ([]Leg, error) {
	personIDs := make([]uuid.UUID, 0, len(planned))
	for _, leg := range planned {
		personIDs = append(personIDs, leg.PersonID)
	}
	people, err := s.entryRepository.ListPersons(ctx, personIDs)
	if err != nil {
		return nil, fmt.Errorf("list conversion people: %w", err)
	}
	byID := make(map[uuid.UUID]domainuser.User, len(people))
	for _, person := range people {
		byID[person.ID] = person
	}
	legs := make([]Leg, 0, len(planned))
	for _, leg := range planned {
		person, ok := byID[leg.PersonID]
		if !ok {
			return nil, fmt.Errorf("%w: %s", domainuser.ErrUserNotFound, leg.PersonID)
		}
		from := leg.From
		if from == nil {
			from = []money.Money{}
		}
		legs = append(legs, Leg{Person: person, From: from, To: leg.To})
	}

	return legs, nil
}

func (s *ConversionServiceImpl) person(ctx context.Context, personID uuid.UUID) (domainuser.User, error) {
	people, err := s.entryRepository.ListPersons(ctx, []uuid.UUID{personID})
	if err != nil {
		return domainuser.User{}, fmt.Errorf("list conversion creator: %w", err)
	}
	if len(people) == 0 {
		return domainuser.User{ID: personID}, nil
	}

	return people[0], nil
}

// conversionLegs turns the planned entries into the expense rows the ledger
// stores. The target currency's row is the one lists show; without one the
// first converted currency's row stands in.
func conversionLegs(
	loaded scope,
	planned domainconversion.Result,
	actor domainuser.User,
	conversionID uuid.UUID,
	now time.Time,
) ([]domainexpense.Expense, uuid.UUID, error) {
	description := conversionDescription(planned.Target)
	legs := make([]domainexpense.Expense, 0, len(planned.Entries))
	primaryID := uuid.Nil
	for _, entry := range planned.Entries {
		legID, err := uuid.NewV7()
		if err != nil {
			return nil, uuid.Nil, fmt.Errorf("new leg id: %w", err)
		}
		payers := make([]domainexpense.Payer, 0, len(entry.Payers))
		var total int64
		for _, payer := range entry.Payers {
			personID, parseErr := uuid.Parse(string(payer.PersonID))
			if parseErr != nil {
				return nil, uuid.Nil, fmt.Errorf("parse payer id: %w", parseErr)
			}
			total += payer.PaidMinor
			payers = append(payers, domainexpense.Payer{
				Person:    domainuser.User{ID: personID},
				PaidMinor: payer.PaidMinor,
			})
		}
		if total <= 0 {
			return nil, uuid.Nil, fmt.Errorf("%w: empty leg in %s", domainconversion.ErrNothingToConvert, entry.Currency)
		}
		shares := make([]domainexpense.Share, 0, len(entry.Shares))
		for _, share := range entry.Shares {
			personID, parseErr := uuid.Parse(string(share.PersonID))
			if parseErr != nil {
				return nil, uuid.Nil, fmt.Errorf("parse share id: %w", parseErr)
			}
			shares = append(shares, domainexpense.Share{
				Person:    domainuser.User{ID: personID},
				OwedMinor: share.OwedMinor,
			})
		}
		legs = append(legs, domainexpense.Expense{
			ID:           legID,
			Kind:         domainexpense.KindConversion,
			GroupID:      loaded.groupID,
			Description:  description,
			Category:     domaincategory.General,
			Currency:     entry.Currency,
			TotalMinor:   total,
			SplitMethod:  split.MethodExact,
			Date:         dateOnly(now),
			Payers:       payers,
			Shares:       shares,
			ConversionID: conversionID,
			CreatedBy:    domainuser.User{ID: actor.ID},
			UpdatedBy:    domainuser.User{ID: actor.ID},
			CreatedAt:    now,
			UpdatedAt:    now,
		})
		if entry.Currency == planned.Target {
			primaryID = legID
		}
	}
	if len(legs) == 0 {
		return nil, uuid.Nil, domainconversion.ErrNothingToConvert
	}
	if primaryID == uuid.Nil {
		primaryID = legs[0].ID
	}

	return legs, primaryID, nil
}

func conversionActivity(
	activityID uuid.UUID,
	input Input,
	loaded scope,
	planned domainconversion.Result,
	primaryID uuid.UUID,
	now time.Time,
) domainactivity.NewActivity {
	recipients := make([]uuid.UUID, 0, len(planned.Legs))
	for _, leg := range planned.Legs {
		recipients = append(recipients, leg.PersonID)
	}
	payload := domainactivity.Payload{
		ExpenseDescription: conversionDescription(planned.Target),
		Currency:           planned.Target.String(),
	}
	if total := convertedTotal(planned); total != 0 {
		payload.TotalMinor = &total
	}

	return domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: input.Actor.ID,
		ViaAgent:    input.ViaAgent,
		Kind:        domainactivity.KindCurrencyConverted,
		GroupID:     loaded.groupID,
		ExpenseID:   primaryID,
		Payload:     payload,
		Recipients:  recipients,
		CreatedAt:   now,
	}
}

// deletionActivity announces an undo or a restore to everyone whose balance the
// conversion moved, like the conversion itself does.
func deletionActivity(
	input DeleteInput,
	stored domainconversion.Conversion,
	kind domainactivity.Kind,
	now time.Time,
) (domainactivity.NewActivity, error) {
	activityID, err := uuid.NewV7()
	if err != nil {
		return domainactivity.NewActivity{}, fmt.Errorf("new activity id: %w", err)
	}
	recipients := make([]uuid.UUID, 0, len(stored.Legs))
	for _, leg := range stored.Legs {
		recipients = append(recipients, leg.PersonID)
	}

	return domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: input.Actor.ID,
		ViaAgent:    input.ViaAgent,
		Kind:        kind,
		GroupID:     stored.GroupID,
		ExpenseID:   stored.PrimaryExpenseID,
		Payload: domainactivity.Payload{
			ExpenseDescription: conversionDescription(stored.Target),
			Currency:           stored.Target.String(),
		},
		Recipients: recipients,
		CreatedAt:  now,
	}, nil
}

func conversionDescription(target money.Currency) string {
	return fmt.Sprintf("Converted to %s", target)
}

func convertedTotal(planned domainconversion.Result) int64 {
	for _, entry := range planned.Entries {
		if entry.Currency != planned.Target {
			continue
		}
		var total int64
		for _, payer := range entry.Payers {
			total += payer.PaidMinor
		}
		return total
	}

	return 0
}

func groupNets(entries []domainbalance.Entry) (map[money.Currency]map[uuid.UUID]int64, error) {
	nets := make(map[money.Currency]map[uuid.UUID]int64)
	for currency, byPerson := range ledger.Nets(ledgerEntries(entries)) {
		people := make(map[uuid.UUID]int64, len(byPerson))
		for person, amount := range byPerson {
			personID, err := uuid.Parse(string(person))
			if err != nil {
				return nil, fmt.Errorf("parse net person id: %w", err)
			}
			people[personID] += amount
		}
		nets[currency] = people
	}

	return nets, nil
}

// directNets is the pair's balance per currency from their direct entries only:
// what one owes the other, mirrored so the two nets add up to zero.
func directNets(me, other uuid.UUID, entries []domainbalance.Entry) map[money.Currency]map[uuid.UUID]int64 {
	nets := make(map[money.Currency]map[uuid.UUID]int64)
	otherID := ledger.PersonID(other.String())
	for _, balance := range ledger.FriendBalances(ledger.PersonID(me.String()), ledgerEntries(entries), nil) {
		if balance.PersonID != otherID || balance.DirectMinor == 0 {
			continue
		}
		nets[balance.Currency] = map[uuid.UUID]int64{me: balance.DirectMinor, other: -balance.DirectMinor}
	}

	return nets
}

func ledgerEntries(entries []domainbalance.Entry) []ledger.Entry {
	converted := make([]ledger.Entry, 0, len(entries))
	for _, entry := range entries {
		converted = append(converted, entry.LedgerEntry())
	}

	return converted
}

func hasAmount(amounts map[uuid.UUID]int64) bool {
	for _, amount := range amounts {
		if amount != 0 {
			return true
		}
	}

	return false
}

func containsPerson(people []domainuser.User, personID uuid.UUID) bool {
	for _, person := range people {
		if person.ID == personID {
			return true
		}
	}

	return false
}

func dateOnly(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}
