package balance

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/service/rates"
)

type BalanceServiceImpl struct {
	entryRepository LedgerEntryRepository
	fxGateway       FXGateway
	now             func() time.Time
}

func NewBalanceService(entryRepository LedgerEntryRepository, fxGateway FXGateway) *BalanceServiceImpl {
	return &BalanceServiceImpl{
		entryRepository: entryRepository,
		fxGateway:       fxGateway,
		now:             func() time.Time { return time.Now().UTC() },
	}
}

func (s *BalanceServiceImpl) GetBalances(ctx context.Context, input BalancesInput) (BalancesOutput, error) {
	entries, err := s.entryRepository.ListEntriesForPerson(ctx, input.Me)
	if err != nil {
		return BalancesOutput{}, fmt.Errorf("list entries for person: %w", err)
	}
	groups, err := s.entryRepository.ListGroupsForPerson(ctx, input.Me)
	if err != nil {
		return BalancesOutput{}, fmt.Errorf("list groups for person: %w", err)
	}
	friends, err := s.entryRepository.ListFriends(ctx, input.Me)
	if err != nil {
		return BalancesOutput{}, fmt.Errorf("list friends: %w", err)
	}

	cache := rates.NewCache(s.fxGateway)
	me := ledgerPersonID(input.Me)
	friendBalances := ledger.FriendBalances(me, ledgerEntries(entries), simplifyGroups(groups))

	breakdowns, breakdownErr := breakdownsByPerson(friendBalances)
	if breakdownErr != nil {
		return BalancesOutput{}, breakdownErr
	}

	amountsByPerson := make(map[uuid.UUID]map[money.Currency]int64, len(breakdowns))
	totalsByCurrency := make(map[money.Currency]*CurrencyTotal)
	for personID, breakdown := range breakdowns {
		amountsByPerson[personID] = breakdown.totals
		for currency, totalMinor := range breakdown.totals {
			total, ok := totalsByCurrency[currency]
			if !ok {
				total = &CurrencyTotal{Currency: currency}
				totalsByCurrency[currency] = total
			}
			switch {
			case totalMinor > 0:
				total.OwedToMeMinor += totalMinor
			case totalMinor < 0:
				total.IOweMinor -= totalMinor
			}
			total.NetMinor += totalMinor
		}
	}

	friendsOutput, err := s.buildFriendBalances(ctx, cache, input.DefaultCurrency, friends, amountsByPerson, breakdowns, groupNamesByID(groups))
	if err != nil {
		return BalancesOutput{}, err
	}

	entriesByGroup := make(map[uuid.UUID][]ledger.Entry)
	for _, entry := range entries {
		if entry.GroupID == uuid.Nil {
			continue
		}
		entriesByGroup[entry.GroupID] = append(entriesByGroup[entry.GroupID], entry.LedgerEntry())
	}
	groupOutput := make([]GroupPosition, 0, len(groups))
	for _, group := range groups {
		nets := ledger.Nets(entriesByGroup[group.ID])
		balances := sortedMoney(netsForPerson(nets, me))
		groupOutput = append(groupOutput, GroupPosition{
			GroupID:   group.ID,
			Balances:  balances,
			Converted: convertedRow(ctx, cache, input.DefaultCurrency, balances),
		})
	}

	totals := make([]CurrencyTotal, 0, len(totalsByCurrency))
	for _, total := range totalsByCurrency {
		totals = append(totals, *total)
	}
	slices.SortFunc(totals, func(a, b CurrencyTotal) int {
		return strings.Compare(a.Currency.String(), b.Currency.String())
	})

	converted := s.convertTotals(ctx, cache, totals, input.DefaultCurrency)

	return BalancesOutput{
		Totals:    totals,
		Converted: converted,
		Friends:   friendsOutput,
		Groups:    groupOutput,
	}, nil
}

func (s *BalanceServiceImpl) buildFriendBalances(
	ctx context.Context,
	cache *rates.Cache,
	defaultCurrency money.Currency,
	friends []domainuser.User,
	amountsByPerson map[uuid.UUID]map[money.Currency]int64,
	breakdowns map[uuid.UUID]personBreakdown,
	groupNames map[uuid.UUID]string,
) ([]PersonBalances, error) {
	persons := make(map[uuid.UUID]domainuser.User, len(friends)+len(amountsByPerson))
	for _, friend := range friends {
		persons[friend.ID] = friend
	}
	var missing []uuid.UUID
	for personID := range amountsByPerson {
		if _, ok := persons[personID]; ok {
			continue
		}
		missing = append(missing, personID)
	}
	if len(missing) > 0 {
		loaded, err := s.entryRepository.ListPersons(ctx, missing)
		if err != nil {
			return nil, fmt.Errorf("list balance persons: %w", err)
		}
		for _, person := range loaded {
			persons[person.ID] = person
		}
	}

	output := make([]PersonBalances, 0, len(persons))
	for personID, person := range persons {
		balances := sortedMoney(amountsByPerson[personID])
		breakdown := breakdowns[personID]
		output = append(output, PersonBalances{
			Person:    person,
			Balances:  balances,
			Converted: convertedRow(ctx, cache, defaultCurrency, balances),
			Groups:    groupBalanceLines(groupNames, breakdown.groups),
			Direct:    sortedMoney(breakdown.direct),
		})
	}
	sortPersonBalances(output)
	return output, nil
}

func (s *BalanceServiceImpl) GetGroupBalances(ctx context.Context, input GroupBalancesInput) (GroupBalancesOutput, error) {
	group, err := s.entryRepository.GetGroup(ctx, input.GroupID)
	if err != nil {
		return GroupBalancesOutput{}, fmt.Errorf("get group: %w", err)
	}
	entries, err := s.entryRepository.ListEntriesByGroup(ctx, input.GroupID)
	if err != nil {
		return GroupBalancesOutput{}, fmt.Errorf("list group entries: %w", err)
	}
	members, err := s.entryRepository.ListGroupMembers(ctx, input.GroupID)
	if err != nil {
		return GroupBalancesOutput{}, fmt.Errorf("list group members: %w", err)
	}
	if !containsPerson(members, input.ViewerID) {
		return GroupBalancesOutput{}, fmt.Errorf("view group balances: %w", domaingroup.ErrGroupNotFound)
	}

	simplified := group.SimplifyDebts
	if input.SimplifyDebts != nil {
		simplified = *input.SimplifyDebts
	}

	ledgerEntries := ledgerEntries(entries)
	nets := ledger.Nets(ledgerEntries)
	debts := ledger.GroupDebts(ledgerEntries, simplified)

	persons := make(map[uuid.UUID]domainuser.User, len(members))
	for _, member := range members {
		persons[member.ID] = member
	}
	missingSeen := make(map[uuid.UUID]struct{}, len(debts))
	var missing []uuid.UUID
	for _, debt := range debts {
		for _, personID := range []ledger.PersonID{debt.From, debt.To} {
			parsed, parseErr := uuid.Parse(string(personID))
			if parseErr != nil {
				return GroupBalancesOutput{}, fmt.Errorf("parse debt person id: %w", parseErr)
			}
			if _, ok := persons[parsed]; ok {
				continue
			}
			if _, ok := missingSeen[parsed]; ok {
				continue
			}
			missingSeen[parsed] = struct{}{}
			missing = append(missing, parsed)
		}
	}
	if len(missing) > 0 {
		loaded, loadErr := s.entryRepository.ListPersons(ctx, missing)
		if loadErr != nil {
			return GroupBalancesOutput{}, fmt.Errorf("list debt persons: %w", loadErr)
		}
		for _, person := range loaded {
			persons[person.ID] = person
		}
	}

	cache := rates.NewCache(s.fxGateway)
	memberBalances := make([]MemberBalances, 0, len(members))
	for _, member := range members {
		balances := sortedMoney(netsForPerson(nets, ledgerPersonID(member.ID)))
		memberBalances = append(memberBalances, MemberBalances{
			Person:    member,
			Balances:  balances,
			Converted: convertedRow(ctx, cache, input.DefaultCurrency, balances),
		})
	}
	debtLines := make([]Debt, 0, len(debts))
	for _, debt := range debts {
		fromID, parseErr := uuid.Parse(string(debt.From))
		if parseErr != nil {
			return GroupBalancesOutput{}, fmt.Errorf("parse debt from id: %w", parseErr)
		}
		toID, parseErr := uuid.Parse(string(debt.To))
		if parseErr != nil {
			return GroupBalancesOutput{}, fmt.Errorf("parse debt to id: %w", parseErr)
		}
		from, fromOK := persons[fromID]
		to, toOK := persons[toID]
		if !fromOK || !toOK {
			continue
		}
		debtLines = append(debtLines, Debt{
			From:        from,
			To:          to,
			Currency:    debt.Currency,
			AmountMinor: debt.AmountMinor,
		})
	}

	return GroupBalancesOutput{
		Members:    memberBalances,
		Debts:      debtLines,
		Simplified: simplified,
	}, nil
}

type personBreakdown struct {
	totals map[money.Currency]int64
	direct map[money.Currency]int64
	groups map[uuid.UUID]map[money.Currency]int64
}

func breakdownsByPerson(friendBalances []ledger.FriendBalance) (map[uuid.UUID]personBreakdown, error) {
	breakdowns := make(map[uuid.UUID]personBreakdown)
	for _, friendBalance := range friendBalances {
		personID, parseErr := uuid.Parse(string(friendBalance.PersonID))
		if parseErr != nil {
			return nil, fmt.Errorf("parse balance person id: %w", parseErr)
		}
		breakdown, ok := breakdowns[personID]
		if !ok {
			breakdown = personBreakdown{
				totals: make(map[money.Currency]int64),
				direct: make(map[money.Currency]int64),
				groups: make(map[uuid.UUID]map[money.Currency]int64),
			}
		}
		breakdown.totals[friendBalance.Currency] += friendBalance.TotalMinor
		breakdown.direct[friendBalance.Currency] += friendBalance.DirectMinor
		for _, groupBalance := range friendBalance.Groups {
			groupID, groupErr := uuid.Parse(string(groupBalance.GroupID))
			if groupErr != nil {
				return nil, fmt.Errorf("parse balance group id: %w", groupErr)
			}
			amounts, ok := breakdown.groups[groupID]
			if !ok {
				amounts = make(map[money.Currency]int64)
				breakdown.groups[groupID] = amounts
			}
			amounts[friendBalance.Currency] += groupBalance.AmountMinor
		}
		breakdowns[personID] = breakdown
	}
	return breakdowns, nil
}

func groupNamesByID(groups []domaingroup.Group) map[uuid.UUID]string {
	names := make(map[uuid.UUID]string, len(groups))
	for _, group := range groups {
		names[group.ID] = group.Name
	}
	return names
}

func groupBalanceLines(groupNames map[uuid.UUID]string, amountsByGroup map[uuid.UUID]map[money.Currency]int64) []GroupBalanceLine {
	lines := make([]GroupBalanceLine, 0, len(amountsByGroup))
	for groupID, amounts := range amountsByGroup {
		name, ok := groupNames[groupID]
		if !ok {
			continue
		}
		balances := sortedMoney(amounts)
		if len(balances) == 0 {
			continue
		}
		lines = append(lines, GroupBalanceLine{GroupID: groupID, GroupName: name, Balances: balances})
	}
	slices.SortFunc(lines, func(a, b GroupBalanceLine) int {
		if c := strings.Compare(a.GroupName, b.GroupName); c != 0 {
			return c
		}
		return strings.Compare(a.GroupID.String(), b.GroupID.String())
	})
	return lines
}

func (s *BalanceServiceImpl) GetFriendBalance(ctx context.Context, input FriendBalanceInput) (FriendBalanceOutput, error) {
	person, err := s.entryRepository.GetPerson(ctx, input.Other)
	if err != nil {
		return FriendBalanceOutput{}, fmt.Errorf("get person: %w", err)
	}
	friends, err := s.entryRepository.ListFriends(ctx, input.Me)
	if err != nil {
		return FriendBalanceOutput{}, fmt.Errorf("list friends: %w", err)
	}
	if !containsPerson(friends, input.Other) {
		return FriendBalanceOutput{}, fmt.Errorf("get friend balance: %w", domainuser.ErrUserNotFound)
	}
	entries, err := s.entryRepository.ListEntriesForPerson(ctx, input.Me)
	if err != nil {
		return FriendBalanceOutput{}, fmt.Errorf("list entries for person: %w", err)
	}
	groups, err := s.entryRepository.ListGroupsForPerson(ctx, input.Me)
	if err != nil {
		return FriendBalanceOutput{}, fmt.Errorf("list groups for person: %w", err)
	}

	cache := rates.NewCache(s.fxGateway)
	me := ledgerPersonID(input.Me)
	other := ledgerPersonID(input.Other)
	var mine []ledger.FriendBalance
	for _, friendBalance := range ledger.FriendBalances(me, ledgerEntries(entries), simplifyGroups(groups)) {
		if friendBalance.PersonID == other {
			mine = append(mine, friendBalance)
		}
	}
	breakdowns, breakdownErr := breakdownsByPerson(mine)
	if breakdownErr != nil {
		return FriendBalanceOutput{}, breakdownErr
	}
	breakdown := breakdowns[input.Other]
	totals := breakdown.totals
	direct := breakdown.direct
	groupLines := groupBalanceLines(groupNamesByID(groups), breakdown.groups)
	for i := range groupLines {
		groupLines[i].Converted = convertedRow(ctx, cache, input.DefaultCurrency, groupLines[i].Balances)
	}

	balances := sortedMoney(totals)

	return FriendBalanceOutput{
		Person:    person,
		Balances:  balances,
		Converted: convertedRow(ctx, cache, input.DefaultCurrency, balances),
		Groups:    groupLines,
		Direct:    sortedMoney(direct),
	}, nil
}

func (s *BalanceServiceImpl) GetSettleUp(ctx context.Context, input SettleUpInput) (SettleUpOutput, error) {
	entries, err := s.entryRepository.ListEntriesForPerson(ctx, input.Me)
	if err != nil {
		return SettleUpOutput{}, fmt.Errorf("list entries for person: %w", err)
	}
	groups, err := s.entryRepository.ListGroupsForPerson(ctx, input.Me)
	if err != nil {
		return SettleUpOutput{}, fmt.Errorf("list groups for person: %w", err)
	}

	me := ledgerPersonID(input.Me)
	var raw []rawSuggestion
	if input.GroupID != uuid.Nil {
		group, groupErr := s.entryRepository.GetGroup(ctx, input.GroupID)
		if groupErr != nil {
			return SettleUpOutput{}, fmt.Errorf("get group: %w", groupErr)
		}
		members, memberErr := s.entryRepository.ListGroupMembers(ctx, input.GroupID)
		if memberErr != nil {
			return SettleUpOutput{}, fmt.Errorf("list group members: %w", memberErr)
		}
		if !containsPerson(members, input.Me) {
			return SettleUpOutput{}, fmt.Errorf("settle up in group: %w", domaingroup.ErrGroupNotFound)
		}
		groupEntries := ledgerEntries(entriesInGroup(entries, input.GroupID))
		groupID := group.ID
		for _, debt := range ledger.GroupDebts(groupEntries, group.SimplifyDebts) {
			if debt.From != me && debt.To != me {
				continue
			}
			raw = append(raw, rawSuggestion{
				from: debt.From, to: debt.To, currency: debt.Currency, amountMinor: debt.AmountMinor, groupID: &groupID,
			})
		}
	} else {
		var directEdges []ledger.Debt
		for _, entry := range entries {
			if entry.GroupID != uuid.Nil {
				continue
			}
			directEdges = append(directEdges, ledger.PairwiseEdges(entry.LedgerEntry())...)
		}
		for _, debt := range ledger.NetDebts(directEdges) {
			if debt.From != me && debt.To != me {
				continue
			}
			raw = append(raw, rawSuggestion{
				from: debt.From, to: debt.To, currency: debt.Currency, amountMinor: debt.AmountMinor,
			})
		}
		for _, group := range groups {
			for _, debt := range ledger.GroupDebts(ledgerEntries(entriesInGroup(entries, group.ID)), group.SimplifyDebts) {
				if debt.From != me && debt.To != me {
					continue
				}
				groupID := group.ID
				raw = append(raw, rawSuggestion{
					from: debt.From, to: debt.To, currency: debt.Currency, amountMinor: debt.AmountMinor, groupID: &groupID,
				})
			}
		}
	}

	if input.PersonID != uuid.Nil {
		other := ledgerPersonID(input.PersonID)
		filtered := make([]rawSuggestion, 0, len(raw))
		for _, suggestion := range raw {
			if suggestion.from == other || suggestion.to == other {
				filtered = append(filtered, suggestion)
			}
		}
		raw = filtered
	}

	slices.SortFunc(raw, func(a, b rawSuggestion) int {
		if c := cmp.Compare(b.amountMinor, a.amountMinor); c != 0 {
			return c
		}
		if c := strings.Compare(string(a.from), string(b.from)); c != 0 {
			return c
		}
		if c := strings.Compare(string(a.to), string(b.to)); c != 0 {
			return c
		}
		if c := strings.Compare(a.currency.String(), b.currency.String()); c != 0 {
			return c
		}
		return strings.Compare(groupKey(a.groupID), groupKey(b.groupID))
	})

	personIDs := make([]uuid.UUID, 0, len(raw))
	seen := make(map[uuid.UUID]struct{}, len(raw))
	for _, suggestion := range raw {
		for _, personID := range []ledger.PersonID{suggestion.from, suggestion.to} {
			parsed, parseErr := uuid.Parse(string(personID))
			if parseErr != nil {
				return SettleUpOutput{}, fmt.Errorf("parse suggestion person id: %w", parseErr)
			}
			if _, ok := seen[parsed]; ok {
				continue
			}
			seen[parsed] = struct{}{}
			personIDs = append(personIDs, parsed)
		}
	}
	persons := make(map[uuid.UUID]domainuser.User, len(personIDs))
	if len(personIDs) > 0 {
		loaded, loadErr := s.entryRepository.ListPersons(ctx, personIDs)
		if loadErr != nil {
			return SettleUpOutput{}, fmt.Errorf("list suggestion persons: %w", loadErr)
		}
		for _, person := range loaded {
			persons[person.ID] = person
		}
	}

	suggestions := make([]Suggestion, 0, len(raw))
	for _, suggestion := range raw {
		fromID, _ := uuid.Parse(string(suggestion.from))
		toID, _ := uuid.Parse(string(suggestion.to))
		from, fromOK := persons[fromID]
		to, toOK := persons[toID]
		if !fromOK || !toOK {
			continue
		}
		suggestions = append(suggestions, Suggestion{
			From: from, To: to, Currency: suggestion.currency, AmountMinor: suggestion.amountMinor, GroupID: suggestion.groupID,
		})
	}

	return SettleUpOutput{Suggestions: suggestions}, nil
}

// IsGroupMemberSettled reports whether the person's net balance in the group is
// zero in every currency.
func (s *BalanceServiceImpl) IsGroupMemberSettled(ctx context.Context, groupID, personID uuid.UUID) (bool, error) {
	if _, err := s.entryRepository.GetGroup(ctx, groupID); err != nil {
		return false, fmt.Errorf("is group member settled: %w", err)
	}
	entries, err := s.entryRepository.ListEntriesByGroup(ctx, groupID)
	if err != nil {
		return false, fmt.Errorf("list group entries: %w", err)
	}
	person := ledgerPersonID(personID)
	for _, amounts := range ledger.Nets(ledgerEntries(entries)) {
		if amounts[person] != 0 {
			return false, nil
		}
	}
	return true, nil
}

// IsGroupSettled reports whether every member's net balance in the group is zero
// in every currency.
func (s *BalanceServiceImpl) IsGroupSettled(ctx context.Context, groupID uuid.UUID) (bool, error) {
	if _, err := s.entryRepository.GetGroup(ctx, groupID); err != nil {
		return false, fmt.Errorf("is group settled: %w", err)
	}
	entries, err := s.entryRepository.ListEntriesByGroup(ctx, groupID)
	if err != nil {
		return false, fmt.Errorf("list group entries: %w", err)
	}
	for _, amounts := range ledger.Nets(ledgerEntries(entries)) {
		for _, amount := range amounts {
			if amount != 0 {
				return false, nil
			}
		}
	}
	return true, nil
}

// IsFriendSettled reports whether my net balance with the other person is zero
// in every currency, across shared groups and direct entries.
func (s *BalanceServiceImpl) IsFriendSettled(ctx context.Context, me, other uuid.UUID) (bool, error) {
	entries, err := s.entryRepository.ListEntriesForPerson(ctx, me)
	if err != nil {
		return false, fmt.Errorf("list entries for person: %w", err)
	}
	groups, err := s.entryRepository.ListGroupsForPerson(ctx, me)
	if err != nil {
		return false, fmt.Errorf("list groups for person: %w", err)
	}
	otherID := ledgerPersonID(other)
	for _, friendBalance := range ledger.FriendBalances(ledgerPersonID(me), ledgerEntries(entries), simplifyGroups(groups)) {
		if friendBalance.PersonID == otherID && friendBalance.TotalMinor != 0 {
			return false, nil
		}
	}
	return true, nil
}

func (s *BalanceServiceImpl) convertTotals(ctx context.Context, cache *rates.Cache, totals []CurrencyTotal, defaultCurrency money.Currency) *ConvertedTotal {
	converted := ConvertedTotal{Currency: defaultCurrency}
	if len(totals) == 0 {
		converted.RatesDate = s.now().Format(domainfx.RateDateLayout)
		return &converted
	}
	ratesDate := ""
	for _, total := range totals {
		if total.Currency == defaultCurrency {
			converted.OwedToMeMinor += total.OwedToMeMinor
			converted.IOweMinor += total.IOweMinor
			continue
		}
		table, err := cache.Table(ctx, total.Currency)
		if err != nil {
			return nil
		}
		owed, err := table.Convert(total.OwedToMeMinor, defaultCurrency)
		if err != nil {
			return nil
		}
		owe, err := table.Convert(total.IOweMinor, defaultCurrency)
		if err != nil {
			return nil
		}
		converted.OwedToMeMinor += owed
		converted.IOweMinor += owe
		if table.Date > ratesDate {
			ratesDate = table.Date
		}
	}
	if ratesDate == "" {
		ratesDate = s.now().Format(domainfx.RateDateLayout)
	}
	converted.NetMinor = converted.OwedToMeMinor - converted.IOweMinor
	converted.RatesDate = ratesDate
	return &converted
}

// convertedRow is the row's balance in the default currency. It is nil when the
// row holds nothing but the default currency, and nil when FX rates are
// unavailable: a balance read never fails because of FX.
func convertedRow(ctx context.Context, cache *rates.Cache, defaultCurrency money.Currency, balances []money.Money) *ConvertedBalances {
	if !defaultCurrency.Valid() {
		return nil
	}
	converted := ConvertedBalances{Currency: defaultCurrency}
	foreign := false
	for _, balance := range balances {
		if balance.AmountMinor == 0 {
			continue
		}
		if balance.Currency == defaultCurrency {
			converted.AmountMinor += balance.AmountMinor
			continue
		}
		foreign = true
		result, err := cache.Convert(ctx, balance.AmountMinor, balance.Currency, defaultCurrency)
		if err != nil {
			return nil
		}
		converted.AmountMinor += result.AmountMinor
		if result.RatesDate > converted.RatesDate {
			converted.RatesDate = result.RatesDate
		}
	}
	if !foreign {
		return nil
	}

	return &converted
}

type rawSuggestion struct {
	from        ledger.PersonID
	to          ledger.PersonID
	currency    money.Currency
	amountMinor int64
	groupID     *uuid.UUID
}

func groupKey(groupID *uuid.UUID) string {
	if groupID == nil {
		return ""
	}
	return groupID.String()
}

func ledgerPersonID(id uuid.UUID) ledger.PersonID {
	return ledger.PersonID(id.String())
}

func ledgerEntries(entries []domainbalance.Entry) []ledger.Entry {
	converted := make([]ledger.Entry, 0, len(entries))
	for _, entry := range entries {
		converted = append(converted, entry.LedgerEntry())
	}
	return converted
}

func entriesInGroup(entries []domainbalance.Entry, groupID uuid.UUID) []domainbalance.Entry {
	filtered := make([]domainbalance.Entry, 0, len(entries))
	for _, entry := range entries {
		if entry.GroupID == groupID {
			filtered = append(filtered, entry)
		}
	}
	return filtered
}

func simplifyGroups(groups []domaingroup.Group) map[ledger.GroupID]bool {
	simplify := make(map[ledger.GroupID]bool, len(groups))
	for _, group := range groups {
		simplify[ledger.GroupID(group.ID.String())] = group.SimplifyDebts
	}
	return simplify
}

func netsForPerson(nets map[money.Currency]map[ledger.PersonID]int64, person ledger.PersonID) map[money.Currency]int64 {
	amounts := make(map[money.Currency]int64, len(nets))
	for currency, byPerson := range nets {
		if amount := byPerson[person]; amount != 0 {
			amounts[currency] = amount
		}
	}
	return amounts
}

func sortedMoney(amounts map[money.Currency]int64) []money.Money {
	balances := make([]money.Money, 0, len(amounts))
	for currency, amount := range amounts {
		if amount == 0 {
			continue
		}
		balances = append(balances, money.Money{Currency: currency, AmountMinor: amount})
	}
	slices.SortFunc(balances, func(a, b money.Money) int {
		return strings.Compare(a.Currency.String(), b.Currency.String())
	})
	return balances
}

func containsPerson(people []domainuser.User, personID uuid.UUID) bool {
	for _, person := range people {
		if person.ID == personID {
			return true
		}
	}
	return false
}

func sortPersonBalances(people []PersonBalances) {
	slices.SortFunc(people, func(a, b PersonBalances) int {
		if c := strings.Compare(a.Person.Name, b.Person.Name); c != 0 {
			return c
		}
		return strings.Compare(a.Person.ID.String(), b.Person.ID.String())
	})
}
