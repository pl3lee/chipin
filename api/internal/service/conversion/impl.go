package conversion

import (
	"context"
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
	loaded, err := s.scope(ctx, s.entryRepository, input.Actor, input.GroupID, input.PersonID)
	if err != nil {
		return PreviewOutput{}, err
	}
	entries, err := s.readScope(ctx, s.entryRepository, loaded, input.Actor)
	if err != nil {
		return PreviewOutput{}, err
	}
	planned, err := s.plan(ctx, rates.NewCache(s.fxGateway), loaded, entries, input.Currency)
	if err != nil {
		return PreviewOutput{}, err
	}
	legs, err := s.legs(ctx, planned.Legs)
	if err != nil {
		return PreviewOutput{}, err
	}

	return PreviewOutput{
		Currency:  planned.Target,
		RatesDate: planned.Table.Date,
		Rates:     ratesOf(planned.Table),
		Legs:      legs,
	}, nil
}

func (s *ConversionServiceImpl) Create(ctx context.Context, input Input) (Conversion, error) {
	now := s.now()
	date, err := ledgerDate(input.Date, now)
	if err != nil {
		return Conversion{}, err
	}
	loaded, err := s.scope(ctx, s.entryRepository, input.Actor, input.GroupID, input.PersonID)
	if err != nil {
		return Conversion{}, err
	}
	stored, err := s.conversionRepository.CreateConversion(ctx, loaded.ref, func(ctx context.Context, reader domainconversion.LedgerReader) (domainconversion.Record, error) {
		entries, readErr := s.readScope(ctx, reader, loaded, input.Actor)
		if readErr != nil {
			return domainconversion.Record{}, readErr
		}
		return s.build(ctx, input, loaded, entries, now, date)
	})
	if err != nil {
		return Conversion{}, err
	}

	return s.present(ctx, stored)
}

// build plans the conversion from the entries its transaction read and packs
// the record it stores.
func (s *ConversionServiceImpl) build(
	ctx context.Context,
	input Input,
	loaded scope,
	entries []domainbalance.Entry,
	now time.Time,
	date time.Time,
) (domainconversion.Record, error) {
	planned, err := s.plan(ctx, rates.NewCache(s.fxGateway), loaded, entries, input.Currency)
	if err != nil {
		return domainconversion.Record{}, err
	}
	conversionID, err := uuid.NewV7()
	if err != nil {
		return domainconversion.Record{}, fmt.Errorf("new conversion id: %w", err)
	}
	activityID, err := uuid.NewV7()
	if err != nil {
		return domainconversion.Record{}, fmt.Errorf("new activity id: %w", err)
	}
	legs, primaryID, err := conversionLegs(loaded.ref, planned, input.Actor, conversionID, date, now)
	if err != nil {
		return domainconversion.Record{}, err
	}

	return domainconversion.Record{
		Conversion: domainconversion.Conversion{
			ID:               conversionID,
			Scope:            loaded.ref.Kind,
			GroupID:          loaded.ref.GroupID,
			PersonIDs:        loaded.ref.PersonIDs,
			Target:           planned.Target,
			Table:            planned.Table,
			PrimaryExpenseID: primaryID,
			Legs:             planned.Legs,
			CreatedBy:        input.Actor,
			CreatedAt:        now,
		},
		Legs:     legs,
		Activity: conversionActivity(activityID, input, loaded.ref, planned, primaryID, now),
	}, nil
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
// the rule its group balances follow and the people allowed to act on it.
type scope struct {
	ref      domainconversion.ScopeRef
	simplify bool
}

// scope authorizes the actor on the group or the friend pair and returns what
// the conversion covers. It only reads membership, so it can run before the
// transaction that locks the scope.
func (s *ConversionServiceImpl) scope(ctx context.Context, reader LedgerEntryRepository, actor domainuser.User, groupID, personID uuid.UUID) (scope, error) {
	switch {
	case groupID != uuid.Nil && personID != uuid.Nil:
		return scope{}, domainconversion.ErrInvalidScope
	case groupID != uuid.Nil:
		return s.groupScope(ctx, reader, actor, groupID)
	case personID != uuid.Nil:
		return s.directScope(ctx, reader, actor, personID)
	default:
		return scope{}, domainconversion.ErrInvalidScope
	}
}

func (s *ConversionServiceImpl) groupScope(ctx context.Context, reader LedgerEntryRepository, actor domainuser.User, groupID uuid.UUID) (scope, error) {
	group, err := reader.GetGroup(ctx, groupID)
	if err != nil {
		return scope{}, fmt.Errorf("get group: %w", err)
	}
	members, err := reader.ListGroupMembers(ctx, groupID)
	if err != nil {
		return scope{}, fmt.Errorf("list group members: %w", err)
	}
	if !containsPerson(members, actor.ID) {
		return scope{}, fmt.Errorf("convert group: %w", domaingroup.ErrGroupNotFound)
	}

	return scope{
		ref:      domainconversion.ScopeRef{Kind: domainconversion.ScopeGroup, GroupID: groupID},
		simplify: group.SimplifyDebts,
	}, nil
}

func (s *ConversionServiceImpl) directScope(ctx context.Context, reader LedgerEntryRepository, actor domainuser.User, personID uuid.UUID) (scope, error) {
	if _, err := reader.GetPerson(ctx, personID); err != nil {
		return scope{}, fmt.Errorf("get person: %w", err)
	}
	friends, err := reader.ListFriends(ctx, actor.ID)
	if err != nil {
		return scope{}, fmt.Errorf("list friends: %w", err)
	}
	if !containsPerson(friends, personID) {
		return scope{}, fmt.Errorf("convert with friend: %w", domainuser.ErrUserNotFound)
	}
	personIDs := []uuid.UUID{actor.ID, personID}
	slices.SortFunc(personIDs, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})

	return scope{ref: domainconversion.ScopeRef{Kind: domainconversion.ScopeDirect, PersonIDs: personIDs}}, nil
}

// readScope reads the entries the conversion covers: every group entry, or the
// actor's direct entries.
func (s *ConversionServiceImpl) readScope(ctx context.Context, reader domainconversion.LedgerReader, loaded scope, actor domainuser.User) ([]domainbalance.Entry, error) {
	if loaded.ref.Kind == domainconversion.ScopeGroup {
		entries, err := reader.ListEntriesByGroup(ctx, loaded.ref.GroupID)
		if err != nil {
			return nil, fmt.Errorf("list group entries: %w", err)
		}
		return entries, nil
	}
	entries, err := reader.ListEntriesForPerson(ctx, actor.ID)
	if err != nil {
		return nil, fmt.Errorf("list entries for person: %w", err)
	}

	return entries, nil
}

func (s *ConversionServiceImpl) plan(ctx context.Context, cache *rates.Cache, loaded scope, entries []domainbalance.Entry, target money.Currency) (domainconversion.Result, error) {
	if !target.Valid() {
		return domainconversion.Result{}, fmt.Errorf("%w: %q", domainconversion.ErrInvalidTarget, target)
	}
	scoped := scopeLedgerOf(loaded, entries)
	debts := scoped.debts
	tables := make(map[money.Currency]domainfx.Rates)
	for _, currency := range sourceCurrencies(debts, target) {
		table, rateErr := cache.Table(ctx, currency)
		if rateErr != nil {
			return domainconversion.Result{}, fmt.Errorf("plan %s to %s: %w", currency, target, rateErr)
		}
		if _, ok := table.Quotes[target]; !ok {
			if table.Partial {
				return domainconversion.Result{}, fmt.Errorf("plan %s to %s: %w", currency, target, domainfx.ErrRatesUnavailable)
			}
			return domainconversion.Result{}, fmt.Errorf("plan %s to %s: %w", currency, target, domainfx.NoRateError{Currency: target})
		}
		tables[currency] = table
	}
	balances, err := targetBalances(scoped.nets, target)
	if err != nil {
		return domainconversion.Result{}, err
	}
	planned, err := domainconversion.Plan(debts, balances, target, tables)
	if err != nil {
		return domainconversion.Result{}, fmt.Errorf("plan conversion: %w", err)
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
		Rates:     ratesOf(stored.Table),
		Legs:      legs,
		CreatedBy: creator,
		CreatedAt: stored.CreatedAt,
		DeletedAt: stored.DeletedAt,
	}, nil
}

func ratesOf(table domainconversion.Table) []Rate {
	currencies := make([]money.Currency, 0, len(table.Quotes))
	for currency := range table.Quotes {
		currencies = append(currencies, currency)
	}
	slices.SortFunc(currencies, func(a, b money.Currency) int {
		return strings.Compare(a.String(), b.String())
	})
	rates := make([]Rate, 0, len(currencies))
	for _, currency := range currencies {
		date := table.QuoteDates[currency]
		if date == "" {
			date = table.Date
		}
		rates = append(rates, Rate{Currency: currency, Rate: table.Quotes[currency], Date: date})
	}

	return rates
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
	ref domainconversion.ScopeRef,
	planned domainconversion.Result,
	actor domainuser.User,
	conversionID uuid.UUID,
	date time.Time,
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
			GroupID:      ref.GroupID,
			Description:  description,
			Category:     domaincategory.General,
			Currency:     entry.Currency,
			TotalMinor:   total,
			SplitMethod:  split.MethodExact,
			Date:         date,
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
	ref domainconversion.ScopeRef,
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
		GroupID:     ref.GroupID,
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

// scopedLedger is the part of the ledger one conversion moves: the pairwise
// debts it reverses and the nets it reads the target currency balance from.
type scopedLedger struct {
	debts []ledger.Debt
	nets  map[money.Currency]map[ledger.PersonID]int64
}

// scopeLedgerOf keeps the part of the ledger the scope covers. A group covers
// its own entries. A direct friendship covers only the edges between its two
// people, the edges the friend balance between them shows, so a balance either
// one holds with a third person stays out of the conversion.
func scopeLedgerOf(loaded scope, entries []domainbalance.Entry) scopedLedger {
	if loaded.ref.Kind == domainconversion.ScopeGroup {
		scoped := make([]ledger.Entry, 0, len(entries))
		for _, entry := range entries {
			scoped = append(scoped, entry.LedgerEntry())
		}
		return scopedLedger{debts: ledger.GroupDebts(scoped, loaded.simplify), nets: ledger.Nets(scoped)}
	}
	edges := make([]ledger.Debt, 0, len(entries))
	for _, entry := range entries {
		if entry.GroupID != uuid.Nil {
			continue
		}
		for _, edge := range ledger.PairwiseEdges(entry.LedgerEntry()) {
			if betweenPair(loaded.ref.PersonIDs, edge) {
				edges = append(edges, edge)
			}
		}
	}
	debts := ledger.NetDebts(edges)

	return scopedLedger{debts: debts, nets: debtNets(debts)}
}

// betweenPair reports whether a debt runs between the two people of a direct
// scope. An entry that names more people contributes only its edge of the pair.
func betweenPair(personIDs []uuid.UUID, debt ledger.Debt) bool {
	if len(personIDs) != 2 {
		return false
	}
	first := ledger.PersonID(personIDs[0].String())
	second := ledger.PersonID(personIDs[1].String())

	return (debt.From == first && debt.To == second) || (debt.From == second && debt.To == first)
}

// debtNets is the net of a set of debts per currency, which netting preserves
// from the entries the debts were read from.
func debtNets(debts []ledger.Debt) map[money.Currency]map[ledger.PersonID]int64 {
	nets := make(map[money.Currency]map[ledger.PersonID]int64)
	for _, debt := range debts {
		byPerson, ok := nets[debt.Currency]
		if !ok {
			byPerson = make(map[ledger.PersonID]int64)
			nets[debt.Currency] = byPerson
		}
		byPerson[debt.From] -= debt.AmountMinor
		byPerson[debt.To] += debt.AmountMinor
	}

	return nets
}

func sourceCurrencies(debts []ledger.Debt, target money.Currency) []money.Currency {
	seen := make(map[money.Currency]struct{}, len(debts))
	currencies := make([]money.Currency, 0, len(debts))
	for _, debt := range debts {
		if debt.Currency == target || debt.AmountMinor == 0 {
			continue
		}
		if _, ok := seen[debt.Currency]; ok {
			continue
		}
		seen[debt.Currency] = struct{}{}
		currencies = append(currencies, debt.Currency)
	}
	slices.SortFunc(currencies, func(a, b money.Currency) int {
		return strings.Compare(a.String(), b.String())
	})

	return currencies
}

func targetBalances(nets map[money.Currency]map[ledger.PersonID]int64, target money.Currency) (map[uuid.UUID]int64, error) {
	balances := make(map[uuid.UUID]int64)
	for person, amount := range nets[target] {
		personID, err := uuid.Parse(string(person))
		if err != nil {
			return nil, fmt.Errorf("parse net person id: %w", err)
		}
		balances[personID] = amount
	}

	return balances, nil
}

func containsPerson(people []domainuser.User, personID uuid.UUID) bool {
	for _, person := range people {
		if person.ID == personID {
			return true
		}
	}

	return false
}

func ledgerDate(requested time.Time, now time.Time) (time.Time, error) {
	today := dateOnly(now)
	if requested.IsZero() {
		return today, nil
	}
	date := dateOnly(requested)
	if date.Before(today.AddDate(0, 0, -1)) || date.After(today.AddDate(0, 0, 1)) {
		return time.Time{}, domainconversion.ErrInvalidDate
	}

	return date, nil
}

func dateOnly(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}
