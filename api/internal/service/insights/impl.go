package insights

import (
	"cmp"
	"context"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/service/rates"
)

const (
	monthFormat    = "2006-01"
	topExpenseSize = 5
	defaultMonths  = 12
)

type InsightsServiceImpl struct {
	entryRepository LedgerEntryRepository
	fxGateway       FXGateway
	now             func() time.Time
}

func NewInsightsService(entryRepository LedgerEntryRepository, fxGateway FXGateway) *InsightsServiceImpl {
	return &InsightsServiceImpl{
		entryRepository: entryRepository,
		fxGateway:       fxGateway,
		now:             func() time.Time { return time.Now().UTC() },
	}
}

func (s *InsightsServiceImpl) GetInsights(ctx context.Context, input InsightsInput) (InsightsOutput, error) {
	start, end := s.dateRange(input.DateFrom, input.DateTo)

	var (
		entries []domainbalance.Entry
		err     error
	)
	if input.GroupID != uuid.Nil {
		if _, groupErr := s.entryRepository.GetGroup(ctx, input.GroupID); groupErr != nil {
			return InsightsOutput{}, fmt.Errorf("get group: %w", groupErr)
		}
		members, memberErr := s.entryRepository.ListGroupMembers(ctx, input.GroupID)
		if memberErr != nil {
			return InsightsOutput{}, fmt.Errorf("list group members: %w", memberErr)
		}
		if !containsPerson(members, input.Me) {
			return InsightsOutput{}, fmt.Errorf("group insights: %w", domaingroup.ErrGroupNotFound)
		}
		entries, err = s.entryRepository.ListEntriesByGroup(ctx, input.GroupID)
	} else {
		entries, err = s.entryRepository.ListEntriesForPerson(ctx, input.Me)
	}
	if err != nil {
		return InsightsOutput{}, fmt.Errorf("list entries: %w", err)
	}

	me := split.PersonID(input.Me.String())
	myShareByCurrency := make(map[money.Currency]int64)
	paidByCurrency := make(map[money.Currency]int64)
	shareByCategory := make(map[category.ID]map[money.Currency]int64)
	shareByMonth := make(map[string]map[money.Currency]int64)
	paidByMonth := make(map[string]map[money.Currency]int64)
	type candidate struct {
		id             uuid.UUID
		currency       money.Currency
		myShare        int64
		convertedShare int64
		date           time.Time
	}
	var candidates []candidate

	for _, entry := range entries {
		if !entry.IsExpense() || !withinRange(entry.Date, start, end) {
			continue
		}
		myShare := sumShares(entry.Shares, me)
		paid := sumPayers(entry.Payers, me)
		if myShare == 0 && paid == 0 {
			continue
		}
		myShareByCurrency[entry.Currency] += myShare
		paidByCurrency[entry.Currency] += paid
		addAmount(shareByCategory, entry.Category, entry.Currency, myShare)
		month := entry.Date.Format(monthFormat)
		addAmount(shareByMonth, month, entry.Currency, myShare)
		addAmount(paidByMonth, month, entry.Currency, paid)
		if myShare > 0 {
			candidates = append(candidates, candidate{id: entry.ID, currency: entry.Currency, myShare: myShare, date: entry.Date})
		}
	}

	converter := insightConverter{cache: rates.NewCache(s.fxGateway), target: input.DefaultCurrency, leftOut: make(map[money.Currency]struct{})}
	myShareTotal, err := converter.sum(ctx, myShareByCurrency, true)
	if err != nil {
		return InsightsOutput{}, fmt.Errorf("convert insights: %w", err)
	}
	paidTotal, err := converter.sum(ctx, paidByCurrency, false)
	if err != nil {
		return InsightsOutput{}, fmt.Errorf("convert insights: %w", err)
	}

	byCategory := make([]CategoryAmount, 0, len(shareByCategory))
	for categoryID, amounts := range shareByCategory {
		amount, convertErr := converter.sum(ctx, amounts, true)
		if convertErr != nil {
			return InsightsOutput{}, fmt.Errorf("convert category insights: %w", convertErr)
		}
		if amount == 0 {
			continue
		}
		byCategory = append(byCategory, CategoryAmount{Category: categoryID, AmountMinor: amount})
	}
	slices.SortFunc(byCategory, func(a, b CategoryAmount) int {
		if c := cmp.Compare(b.AmountMinor, a.AmountMinor); c != 0 {
			return c
		}
		return strings.Compare(string(a.Category), string(b.Category))
	})

	months := monthSpan(start, end)
	byMonth := make([]MonthAmount, 0, len(months))
	for _, month := range months {
		myShare, convertErr := converter.sum(ctx, shareByMonth[month], true)
		if convertErr != nil {
			return InsightsOutput{}, fmt.Errorf("convert month insights: %w", convertErr)
		}
		paid, convertErr := converter.sum(ctx, paidByMonth[month], false)
		if convertErr != nil {
			return InsightsOutput{}, fmt.Errorf("convert month insights: %w", convertErr)
		}
		byMonth = append(byMonth, MonthAmount{Month: month, MyShareMinor: myShare, PaidMinor: paid})
	}

	kept := candidates[:0]
	for _, candidate := range candidates {
		convertedShare, included, convertErr := converter.convert(ctx, candidate.myShare, candidate.currency, true)
		if convertErr != nil {
			return InsightsOutput{}, fmt.Errorf("convert top expense share: %w", convertErr)
		}
		if !included {
			continue
		}
		candidate.convertedShare = convertedShare
		kept = append(kept, candidate)
	}
	candidates = kept
	slices.SortFunc(candidates, func(a, b candidate) int {
		if c := cmp.Compare(b.convertedShare, a.convertedShare); c != 0 {
			return c
		}
		if c := b.date.Compare(a.date); c != 0 {
			return c
		}
		return strings.Compare(a.id.String(), b.id.String())
	})
	if len(candidates) > topExpenseSize {
		candidates = candidates[:topExpenseSize]
	}
	topIDs := make([]uuid.UUID, 0, len(candidates))
	for _, top := range candidates {
		topIDs = append(topIDs, top.id)
	}
	topExpenses, err := s.entryRepository.ListExpenseRecords(ctx, input.Me, topIDs)
	if err != nil {
		return InsightsOutput{}, fmt.Errorf("list top expenses: %w", err)
	}
	for index := range topExpenses {
		topExpenses[index].MyEffectMinor = expenseEffect(topExpenses[index], input.Me)
	}

	return InsightsOutput{
		Currency:          input.DefaultCurrency,
		LeftOutCurrencies: converter.leftOutCurrencies(),
		Approximate:       converter.approximate,
		RatesDate:         converter.shareRatesDate,
		MyShareMinor:      myShareTotal,
		PaidMinor:         paidTotal,
		ByCategory:        byCategory,
		ByMonth:           byMonth,
		TopExpenses:       topExpenses,
	}, nil
}

func (s *InsightsServiceImpl) GetGroupTotals(ctx context.Context, input GroupTotalsInput) (GroupTotalsOutput, error) {
	if _, err := s.entryRepository.GetGroup(ctx, input.GroupID); err != nil {
		return GroupTotalsOutput{}, fmt.Errorf("get group: %w", err)
	}
	members, err := s.entryRepository.ListGroupMembers(ctx, input.GroupID)
	if err != nil {
		return GroupTotalsOutput{}, fmt.Errorf("list group members: %w", err)
	}
	if !containsPerson(members, input.ViewerID) {
		return GroupTotalsOutput{}, fmt.Errorf("group totals: %w", domaingroup.ErrGroupNotFound)
	}
	entries, err := s.entryRepository.ListEntriesByGroup(ctx, input.GroupID)
	if err != nil {
		return GroupTotalsOutput{}, fmt.Errorf("list group entries: %w", err)
	}

	type figures struct {
		spent int64
		paid  map[uuid.UUID]int64
		share map[uuid.UUID]int64
	}
	byCurrency := make(map[money.Currency]*figures)
	referenced := make(map[uuid.UUID]struct{})
	for _, entry := range entries {
		if !entry.IsExpense() || !withinRange(entry.Date, input.DateFrom, input.DateTo) {
			continue
		}
		current, ok := byCurrency[entry.Currency]
		if !ok {
			current = &figures{paid: make(map[uuid.UUID]int64), share: make(map[uuid.UUID]int64)}
			byCurrency[entry.Currency] = current
		}
		for _, payer := range entry.Payers {
			personID, parseErr := uuid.Parse(string(payer.PersonID))
			if parseErr != nil {
				return GroupTotalsOutput{}, fmt.Errorf("parse payer id: %w", parseErr)
			}
			current.paid[personID] += payer.PaidMinor
			current.spent += payer.PaidMinor
			referenced[personID] = struct{}{}
		}
		for _, share := range entry.Shares {
			personID, parseErr := uuid.Parse(string(share.PersonID))
			if parseErr != nil {
				return GroupTotalsOutput{}, fmt.Errorf("parse share person id: %w", parseErr)
			}
			current.share[personID] += share.OwedMinor
			referenced[personID] = struct{}{}
		}
	}

	persons := make(map[uuid.UUID]domainuser.User, len(members)+len(referenced))
	for _, member := range members {
		persons[member.ID] = member
	}
	var missing []uuid.UUID
	for personID := range referenced {
		if _, ok := persons[personID]; ok {
			continue
		}
		missing = append(missing, personID)
	}
	if len(missing) > 0 {
		loaded, loadErr := s.entryRepository.ListPersons(ctx, missing)
		if loadErr != nil {
			return GroupTotalsOutput{}, fmt.Errorf("list total persons: %w", loadErr)
		}
		for _, person := range loaded {
			persons[person.ID] = person
		}
	}
	people := make([]domainuser.User, 0, len(persons))
	for _, person := range persons {
		people = append(people, person)
	}
	slices.SortFunc(people, func(a, b domainuser.User) int {
		if c := strings.Compare(a.Name, b.Name); c != 0 {
			return c
		}
		return strings.Compare(a.ID.String(), b.ID.String())
	})

	totals := make([]GroupTotal, 0, len(byCurrency))
	for currency, current := range byCurrency {
		total := GroupTotal{Currency: currency, SpentMinor: current.spent}
		for _, person := range people {
			total.Members = append(total.Members, GroupTotalMember{
				Person:     person,
				PaidMinor:  current.paid[person.ID],
				ShareMinor: current.share[person.ID],
			})
		}
		totals = append(totals, total)
	}
	slices.SortFunc(totals, func(a, b GroupTotal) int {
		return strings.Compare(a.Currency.String(), b.Currency.String())
	})

	return GroupTotalsOutput{Totals: totals}, nil
}

func (s *InsightsServiceImpl) dateRange(dateFrom, dateTo time.Time) (time.Time, time.Time) {
	end := s.now().Truncate(24 * time.Hour)
	if !dateTo.IsZero() {
		end = dateTo
	}
	start := time.Date(end.Year(), end.Month(), 1, 0, 0, 0, 0, time.UTC).AddDate(0, -(defaultMonths - 1), 0)
	if !dateFrom.IsZero() {
		start = dateFrom
	}
	return start, end
}

func withinRange(date, from, to time.Time) bool {
	if !from.IsZero() && date.Before(from) {
		return false
	}
	if !to.IsZero() && date.After(to) {
		return false
	}
	return true
}

func monthSpan(start, end time.Time) []string {
	current := time.Date(start.Year(), start.Month(), 1, 0, 0, 0, 0, time.UTC)
	last := time.Date(end.Year(), end.Month(), 1, 0, 0, 0, 0, time.UTC)
	months := make([]string, 0, defaultMonths)
	for !current.After(last) {
		months = append(months, current.Format(monthFormat))
		current = current.AddDate(0, 1, 0)
	}
	return months
}

func expenseEffect(expense domainexpense.Expense, personID uuid.UUID) int64 {
	var paid, owed int64
	for _, payer := range expense.Payers {
		if payer.Person.ID == personID {
			paid += payer.PaidMinor
		}
	}
	for _, share := range expense.Shares {
		if share.Person.ID == personID {
			owed += share.OwedMinor
		}
	}
	return paid - owed
}

func sumShares(shares []split.Share, person split.PersonID) int64 {
	var total int64
	for _, share := range shares {
		if share.PersonID == person {
			total += share.OwedMinor
		}
	}
	return total
}

func sumPayers(payers []split.Payer, person split.PersonID) int64 {
	var total int64
	for _, payer := range payers {
		if payer.PersonID == person {
			total += payer.PaidMinor
		}
	}
	return total
}

func addAmount[K comparable](amounts map[K]map[money.Currency]int64, key K, currency money.Currency, amount int64) {
	byCurrency, ok := amounts[key]
	if !ok {
		byCurrency = make(map[money.Currency]int64)
		amounts[key] = byCurrency
	}
	byCurrency[currency] += amount
}

func containsPerson(people []domainuser.User, personID uuid.UUID) bool {
	for _, person := range people {
		if person.ID == personID {
			return true
		}
	}
	return false
}

type insightConverter struct {
	cache          *rates.Cache
	target         money.Currency
	leftOut        map[money.Currency]struct{}
	approximate    bool
	shareRatesDate string
}

func (c *insightConverter) convert(ctx context.Context, amount int64, currency money.Currency, isMyShare bool) (int64, bool, error) {
	if currency == c.target || amount == 0 {
		return amount, true, nil
	}
	converted, err := c.cache.Convert(ctx, amount, currency, c.target)
	if err != nil {
		if rates.LeftOut(err) {
			c.leftOut[currency] = struct{}{}
			return 0, false, nil
		}
		return 0, false, err
	}
	c.approximate = true
	if isMyShare && converted.RatesDate > c.shareRatesDate {
		c.shareRatesDate = converted.RatesDate
	}

	return converted.AmountMinor, true, nil
}

func (c *insightConverter) sum(ctx context.Context, amounts map[money.Currency]int64, isMyShare bool) (int64, error) {
	var total int64
	for currency, amount := range amounts {
		converted, included, err := c.convert(ctx, amount, currency, isMyShare)
		if err != nil {
			return 0, err
		}
		if included {
			total += converted
		}
	}

	return total, nil
}

func (c *insightConverter) leftOutCurrencies() []money.Currency {
	var currencies []money.Currency
	for currency := range c.leftOut {
		currencies = append(currencies, currency)
	}
	slices.SortFunc(currencies, func(a, b money.Currency) int {
		return strings.Compare(a.String(), b.String())
	})

	return currencies
}
