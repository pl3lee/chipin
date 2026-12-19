package csvexchange

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"math/big"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
	"github.com/pl3lee/chipin/api/internal/domain/moderation"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/pl3lee/chipin/api/internal/domain/splitwisecsv"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
)

const (
	exportPageSize = 200
	paymentLabel   = "Payment"
	allSlug        = "all"
	groupSlug      = "group"
	maxSlugLength  = 60
)

type ExchangeServiceImpl struct {
	expenses ExpenseRepository
	groups   GroupService
	now      func() time.Time
	newID    func() (uuid.UUID, error)
}

func NewExchangeService(expenses ExpenseRepository, groups GroupService) *ExchangeServiceImpl {
	return &ExchangeServiceImpl{
		expenses: expenses,
		groups:   groups,
		now:      func() time.Time { return time.Now().UTC() },
		newID:    uuid.NewV7,
	}
}

type ExportInput struct {
	Actor   domainuser.User
	GroupID uuid.UUID
}

type ExportOutput struct {
	Filename string
	Content  []byte
}

type PreviewImportInput struct {
	Actor   domainuser.User
	GroupID uuid.UUID
	File    io.Reader
}

type ImportPreview struct {
	PeopleColumns    []string
	RowCount         int
	PaymentCount     int
	Currencies       []string
	SuggestedMapping []SuggestedMapping
	SampleRows       []ImportPreviewRow
}

type ImportPreviewRow struct {
	Date          string
	Description   string
	Category      string
	Cost          string
	Currency      string
	IsPayment     bool
	PaidByColumns []string
}

type SuggestedMapping struct {
	Column   string
	PersonID uuid.UUID
}

// ImportInput imports a Splitwise CSV into one group using an explicit mapping.
// ViaAgent marks the activities when the import authenticated with an API key.
type ImportInput struct {
	Actor    domainuser.User
	ViaAgent bool
	GroupID  uuid.UUID
	File     io.Reader
	FileName string
	Mapping  []ColumnMapping
}

// ColumnMapping maps one person column to a current member or to a placeholder
// the import creates and adds to the group.
type ColumnMapping struct {
	Column                string
	PersonID              uuid.UUID
	CreatePlaceholderName string
}

type ImportOutput struct {
	ImportedCount int
}

func (s *ExchangeServiceImpl) Export(ctx context.Context, input ExportInput) (ExportOutput, error) {
	slug := allSlug
	var members []domainuser.User
	if input.GroupID != uuid.Nil {
		group, err := s.loadGroup(ctx, input.Actor.ID, input.GroupID)
		if err != nil {
			return ExportOutput{}, err
		}
		slug = slugify(group.Name)
		members = memberUsers(group)
	}

	entries, err := s.listEntries(ctx, input.Actor.ID, input.GroupID)
	if err != nil {
		return ExportOutput{}, err
	}
	people := exportPeople(entries)
	if len(people) == 0 {
		people = sortedPeople(members)
	}
	if len(people) == 0 {
		return ExportOutput{}, ErrNothingToExport
	}

	var content bytes.Buffer
	if err := splitwisecsv.Write(&content, peopleNames(people), exportRows(entries, people)); err != nil {
		return ExportOutput{}, fmt.Errorf("write export: %w", err)
	}

	return ExportOutput{
		Filename: fmt.Sprintf("chipin-%s-%s.csv", slug, s.now().Format(time.DateOnly)),
		Content:  content.Bytes(),
	}, nil
}

func (s *ExchangeServiceImpl) PreviewImport(ctx context.Context, input PreviewImportInput) (ImportPreview, error) {
	group, err := s.loadGroup(ctx, input.Actor.ID, input.GroupID)
	if err != nil {
		return ImportPreview{}, err
	}
	parsed, err := splitwisecsv.Parse(input.File)
	if err != nil {
		return ImportPreview{}, err
	}

	const sampleSize = 3
	rows := parsed.Rows
	if len(rows) > sampleSize {
		rows = rows[:sampleSize]
	}
	samples := make([]ImportPreviewRow, 0, len(rows))
	for _, row := range rows {
		samples = append(samples, ImportPreviewRow{
			Date: row.Date.Format(time.DateOnly), Description: row.Description,
			Category: row.Category, Cost: row.Cost, Currency: row.Currency,
			IsPayment: row.IsPayment, PaidByColumns: previewPayerColumns(parsed.People, row.Nets),
		})
	}
	return ImportPreview{
		PeopleColumns:    parsed.People,
		RowCount:         len(parsed.Rows),
		PaymentCount:     countPayments(parsed.Rows),
		Currencies:       fileCurrencies(parsed.Rows),
		SuggestedMapping: suggestMapping(parsed.People, group),
		SampleRows:       samples,
	}, nil
}

func (s *ExchangeServiceImpl) Import(ctx context.Context, input ImportInput) (ImportOutput, error) {
	group, err := s.loadGroup(ctx, input.Actor.ID, input.GroupID)
	if err != nil {
		return ImportOutput{}, err
	}
	parsed, err := splitwisecsv.Parse(input.File)
	if err != nil {
		return ImportOutput{}, err
	}
	now := s.now()
	people, importPeople, err := s.resolveMapping(input.Actor.ID, group, parsed.People, input.Mapping, now)
	if err != nil {
		return ImportOutput{}, err
	}

	expenses := make([]domainexpense.Expense, 0, len(parsed.Rows))
	for _, row := range parsed.Rows {
		built, buildErr := s.buildExpense(input.Actor, row, row.Line, group.ID, parsed.People, people, now)
		if buildErr != nil {
			return ImportOutput{}, buildErr
		}
		built.ModerateText(ctx, nil)
		expenses = append(expenses, built)
	}
	if len(expenses) == 0 {
		return ImportOutput{ImportedCount: 0}, nil
	}

	for index := range importPeople.Placeholders {
		person := &importPeople.Placeholders[index]
		person.Name = moderation.Mask(ctx, moderation.DisplayName, person.Name)
	}
	filename := moderation.Mask(ctx, moderation.ImportFilename, input.FileName)
	record, err := s.importActivity(input.Actor, input.ViaAgent, group, len(expenses), filename, now)
	if err != nil {
		return ImportOutput{}, err
	}
	if createErr := s.expenses.ImportExpenses(ctx, expenses, record, importPeople); createErr != nil {
		return ImportOutput{}, createErr
	}

	return ImportOutput{ImportedCount: len(expenses)}, nil
}

func (s *ExchangeServiceImpl) loadGroup(ctx context.Context, actorID uuid.UUID, groupID uuid.UUID) (domaingroup.Group, error) {
	result, err := s.groups.GetGroup(ctx, groupservice.GetGroupInput{UserID: actorID, GroupID: groupID})
	if err != nil {
		return domaingroup.Group{}, fmt.Errorf("get group: %w", err)
	}

	return result.Group, nil
}

func (s *ExchangeServiceImpl) listEntries(ctx context.Context, actorID uuid.UUID, groupID uuid.UUID) ([]domainexpense.Expense, error) {
	entries := make([]domainexpense.Expense, 0, exportPageSize)
	var cursor *domainexpense.Cursor
	for {
		page, err := s.expenses.ListExpenses(ctx, domainexpense.ListQuery{
			ActorUserID:           actorID,
			GroupID:               groupID,
			IncludeConversionLegs: true,
			Limit:                 exportPageSize,
			Cursor:                cursor,
		})
		if err != nil {
			return nil, fmt.Errorf("list expenses: %w", err)
		}
		entries = append(entries, page.Expenses...)
		if page.NextCursor == nil {
			break
		}
		cursor = page.NextCursor
	}
	slices.SortFunc(entries, func(a, b domainexpense.Expense) int {
		if diff := a.Date.Compare(b.Date); diff != 0 {
			return diff
		}
		if diff := a.CreatedAt.Compare(b.CreatedAt); diff != 0 {
			return diff
		}

		return strings.Compare(a.ID.String(), b.ID.String())
	})

	return entries, nil
}

func (s *ExchangeServiceImpl) resolveMapping(
	actorID uuid.UUID,
	group domaingroup.Group,
	columns []string,
	mapping []ColumnMapping,
	now time.Time,
) ([]uuid.UUID, domainexpense.ImportPeople, error) {
	positions := make(map[string]int, len(columns))
	for index, column := range columns {
		positions[strings.TrimSpace(column)] = index
	}

	people := make([]uuid.UUID, len(columns))
	var importPeople domainexpense.ImportPeople
	for _, entry := range mapping {
		column := strings.TrimSpace(entry.Column)
		position, ok := positions[column]
		if !ok {
			return nil, importPeople, fmt.Errorf("%w: column %q is not in the file", ErrInvalidMapping, entry.Column)
		}
		if people[position] != uuid.Nil {
			return nil, importPeople, fmt.Errorf("%w: column %q is mapped twice", ErrInvalidMapping, column)
		}
		person, err := s.mappedPerson(actorID, group, entry, now)
		if err != nil {
			return nil, importPeople, err
		}
		people[position] = person.ID
		if entry.PersonID == uuid.Nil {
			importPeople.Placeholders = append(importPeople.Placeholders, person)
		} else {
			importPeople.ExistingIDs = append(importPeople.ExistingIDs, person.ID)
		}
	}
	for position, column := range columns {
		if people[position] == uuid.Nil {
			return nil, importPeople, fmt.Errorf("%w: every person column needs a mapping, %q has none", ErrInvalidMapping, column)
		}
	}

	return people, importPeople, nil
}

func (s *ExchangeServiceImpl) mappedPerson(
	actorID uuid.UUID,
	group domaingroup.Group,
	entry ColumnMapping,
	now time.Time,
) (domainuser.User, error) {
	placeholderName := strings.TrimSpace(entry.CreatePlaceholderName)
	switch {
	case entry.PersonID != uuid.Nil && placeholderName != "":
		return domainuser.User{}, fmt.Errorf("%w: column %q maps to a person and to a placeholder", ErrInvalidMapping, entry.Column)
	case entry.PersonID != uuid.Nil:
		member, ok := group.Member(entry.PersonID)
		if !ok {
			return domainuser.User{}, fmt.Errorf("%w: column %q maps to a person who is not a current member of this group", ErrPersonNotMember, entry.Column)
		}
		// An import creates new expenses, so the same rule as the editor
		// applies: a deleted person cannot be given new charges.
		if member.User.IsDeleted() {
			return domainuser.User{}, fmt.Errorf("%w: column %q maps to a person who deleted their account", ErrPersonDeleted, entry.Column)
		}

		return member.User, nil
	case placeholderName != "":
		name, err := domainperson.NormalizeName(placeholderName)
		if err != nil {
			return domainuser.User{}, fmt.Errorf("%w: placeholder in column %q: %w", ErrInvalidMapping, entry.Column, err)
		}
		id, err := s.newID()
		if err != nil {
			return domainuser.User{}, fmt.Errorf("new placeholder id: %w", err)
		}
		return domainuser.NewPlaceholder(id, name, actorID, now), nil
	default:
		return domainuser.User{}, fmt.Errorf("%w: column %q needs a person_id or a create_placeholder_name", ErrInvalidMapping, entry.Column)
	}
}

func (s *ExchangeServiceImpl) buildExpense(
	actor domainuser.User,
	row splitwisecsv.Row,
	line int,
	groupID uuid.UUID,
	columns []string,
	people []uuid.UUID,
	now time.Time,
) (domainexpense.Expense, error) {
	currency, err := domainmoney.ParseCurrency(row.Currency)
	if err != nil {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: fmt.Sprintf("currency %q is not an ISO 4217 code", row.Currency)}
	}
	cost, err := domainmoney.ParseDecimal(row.Cost, currency)
	if err != nil {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: fmt.Sprintf("cost %q is not a %s amount", row.Cost, currency)}
	}
	if cost <= 0 {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: fmt.Sprintf("cost must be positive, got %q", row.Cost)}
	}

	if len(row.Nets) != len(people) {
		return domainexpense.Expense{}, &RowError{
			Line:   line,
			Reason: fmt.Sprintf("%d net columns, the file has %d person columns", len(row.Nets), len(people)),
		}
	}

	nets := make([]int64, len(row.Nets))
	var total int64
	for index, raw := range row.Nets {
		net, parseErr := domainmoney.ParseDecimal(raw, currency)
		if parseErr != nil {
			return domainexpense.Expense{}, &RowError{
				Line:   line,
				Reason: fmt.Sprintf("%s's net %q is not a %s amount", strings.TrimSpace(columns[index]), raw, currency),
			}
		}
		nets[index] = net
		total += net
	}
	if total != 0 {
		return domainexpense.Expense{}, &RowError{
			Line:   line,
			Reason: fmt.Sprintf("nets add up to %s, not zero", domainmoney.FormatDecimal(total, currency)),
		}
	}

	if row.IsPayment {
		return buildPayment(row, line, groupID, people, currency, cost, nets, actor, now, s.newID)
	}

	return buildSplitExpense(actor, row, line, groupID, columns, people, currency, cost, nets, now, s.newID)
}

func buildSplitExpense(
	actor domainuser.User,
	row splitwisecsv.Row,
	line int,
	groupID uuid.UUID,
	columns []string,
	people []uuid.UUID,
	currency domainmoney.Currency,
	cost int64,
	nets []int64,
	now time.Time,
	newID func() (uuid.UUID, error),
) (domainexpense.Expense, error) {
	weights := make([]domainsplit.Weight, 0, len(nets))
	payerIDs := make([]uuid.UUID, 0, len(nets))
	for index, net := range nets {
		if net <= 0 {
			continue
		}
		weights = append(weights, domainsplit.Weight{
			PersonID: domainsplit.PersonID(people[index].String()),
			Value:    new(big.Rat).SetInt64(net),
		})
		payerIDs = append(payerIDs, people[index])
	}
	if len(weights) == 0 {
		// Every net is zero because each person paid their own share, so no
		// net says who paid. Paying each person their equal part keeps every
		// balance at zero.
		for _, personID := range people {
			weights = append(weights, domainsplit.Weight{
				PersonID: domainsplit.PersonID(personID.String()),
				Value:    new(big.Rat).SetInt64(1),
			})
			payerIDs = append(payerIDs, personID)
		}
	}
	if len(weights) == 0 {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: "no one paid for this row"}
	}
	paid, err := domainsplit.Allocate(cost, weights)
	if err != nil {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: err.Error()}
	}

	payers := make([]domainexpense.Payer, 0, len(payerIDs))
	participants := make([]domainexpense.Participant, 0, len(nets))
	paidByPerson := make(map[uuid.UUID]int64, len(payerIDs))
	for index, personID := range payerIDs {
		if paid[index] <= 0 {
			return domainexpense.Expense{}, &RowError{
				Line:   line,
				Reason: fmt.Sprintf("%s's paid share rounds to zero, so the row cannot be split", personName(columns, people, personID)),
			}
		}
		payers = append(payers, domainexpense.Payer{
			Person:    domainuser.User{ID: personID},
			PaidMinor: paid[index],
		})
		paidByPerson[personID] = paid[index]
	}
	for index, net := range nets {
		owed := paidByPerson[people[index]] - net
		participants = append(participants, domainexpense.Participant{
			PersonID: people[index],
			Value:    strconv.FormatInt(owed, 10),
		})
	}

	return buildStoredExpense(actor, domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: row.Description,
		Category:    mapCategory(row.Category),
		Currency:    currency,
		TotalMinor:  cost,
		Date:        row.Date,
		Payers:      payers,
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodExact,
			Participants: participants,
		},
	}, line, now, newID)
}

func buildPayment(
	row splitwisecsv.Row,
	line int,
	groupID uuid.UUID,
	people []uuid.UUID,
	currency domainmoney.Currency,
	cost int64,
	nets []int64,
	actor domainuser.User,
	now time.Time,
	newID func() (uuid.UUID, error),
) (domainexpense.Expense, error) {
	senders := make([]int, 0, 1)
	receivers := make([]int, 0, 1)
	for index, net := range nets {
		switch {
		case net > 0:
			senders = append(senders, index)
		case net < 0:
			receivers = append(receivers, index)
		}
	}
	if len(senders) != 1 || len(receivers) != 1 {
		return domainexpense.Expense{}, &RowError{
			Line:   line,
			Reason: fmt.Sprintf("a payment needs exactly one sender and one receiver, this row has %d and %d", len(senders), len(receivers)),
		}
	}
	if nets[senders[0]] != cost || nets[receivers[0]] != -cost {
		return domainexpense.Expense{}, &RowError{
			Line: line,
			Reason: fmt.Sprintf("a payment of %s needs nets of %s and %s, this row has %s and %s",
				domainmoney.FormatDecimal(cost, currency),
				domainmoney.FormatDecimal(cost, currency),
				domainmoney.FormatDecimal(-cost, currency),
				domainmoney.FormatDecimal(nets[senders[0]], currency),
				domainmoney.FormatDecimal(nets[receivers[0]], currency)),
		}
	}

	payment, err := domainexpense.PaymentInput{
		GroupID:      groupID,
		FromPersonID: people[senders[0]],
		ToPersonID:   people[receivers[0]],
		Currency:     currency,
		AmountMinor:  cost,
		Date:         row.Date,
	}.PaymentValidated()
	if err != nil {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: err.Error()}
	}

	return buildStoredExpense(actor, payment, line, now, newID)
}

func buildStoredExpense(
	actor domainuser.User,
	input domainexpense.Input,
	line int,
	now time.Time,
	newID func() (uuid.UUID, error),
) (domainexpense.Expense, error) {
	validated, err := input.Validated()
	if err != nil {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: err.Error()}
	}
	shares, err := validated.ComputedShares()
	if err != nil {
		return domainexpense.Expense{}, &RowError{Line: line, Reason: err.Error()}
	}
	expenseID, err := newID()
	if err != nil {
		return domainexpense.Expense{}, fmt.Errorf("new expense id: %w", err)
	}

	return domainexpense.Expense{
		ID:          expenseID,
		Kind:        validated.Kind,
		GroupID:     validated.GroupID,
		Description: validated.Description,
		Category:    validated.Category,
		Currency:    validated.Currency,
		TotalMinor:  validated.TotalMinor,
		SplitMethod: validated.Split.Method,
		ExtrasMinor: validated.Split.ExtrasMinor,
		Date:        dateOnly(validated.Date),
		Notes:       validated.Notes,
		Repeat:      validated.Repeat,
		Payers:      validated.Payers,
		Shares:      shares,
		CreatedBy:   domainuser.User{ID: actor.ID},
		UpdatedBy:   domainuser.User{ID: actor.ID},
		CreatedAt:   now,
		UpdatedAt:   now,
	}, nil
}

func (s *ExchangeServiceImpl) importActivity(
	actor domainuser.User,
	viaAgent bool,
	group domaingroup.Group,
	count int,
	fileName string,
	now time.Time,
) (domainactivity.NewActivity, error) {
	activityID, err := s.newID()
	if err != nil {
		return domainactivity.NewActivity{}, fmt.Errorf("new activity id: %w", err)
	}
	description := fmt.Sprintf("Imported %d entries", count)
	if trimmed := strings.TrimSpace(fileName); trimmed != "" {
		description = fmt.Sprintf("Imported %d entries from %s", count, trimmed)
	}

	return domainactivity.NewActivity{
		ID:          activityID,
		ActorUserID: actor.ID,
		ViaAgent:    viaAgent,
		Kind:        domainactivity.KindExpenseCreated,
		GroupID:     group.ID,
		Payload: domainactivity.Payload{
			ExpenseDescription: description,
			GroupName:          group.Name,
		},
		CreatedAt: now,
	}, nil
}

// mapCategory accepts a ChipIn label before falling back to the Splitwise
// label map, so a ChipIn export imports back with its categories intact.
func mapCategory(label string) domaincategory.ID {
	normalized := strings.ToLower(strings.Join(strings.Fields(label), " "))
	for _, candidate := range domaincategory.All() {
		if strings.ToLower(candidate.Label) == normalized {
			return candidate.ID
		}
	}

	return splitwisecsv.MapCategory(label)
}

func exportPeople(entries []domainexpense.Expense) []domainuser.User {
	byID := make(map[uuid.UUID]domainuser.User, len(entries))
	for _, entry := range entries {
		for _, payer := range entry.Payers {
			byID[payer.Person.ID] = payer.Person
		}
		for _, share := range entry.Shares {
			byID[share.Person.ID] = share.Person
		}
	}
	people := make([]domainuser.User, 0, len(byID))
	for _, person := range byID {
		people = append(people, person)
	}

	return sortedPeople(people)
}

func sortedPeople(people []domainuser.User) []domainuser.User {
	sorted := slices.Clone(people)
	slices.SortFunc(sorted, func(a, b domainuser.User) int {
		if diff := strings.Compare(a.Name, b.Name); diff != 0 {
			return diff
		}

		return strings.Compare(a.ID.String(), b.ID.String())
	})

	return sorted
}

func peopleNames(people []domainuser.User) []string {
	reserved := make(map[string]struct{}, len(people))
	for _, person := range people {
		reserved[splitwisecsv.PersonColumnKey(person.Name)] = struct{}{}
	}
	names := make([]string, 0, len(people))
	used := make(map[string]struct{}, len(people))
	for _, person := range people {
		candidate := person.Name
		if _, taken := used[splitwisecsv.PersonColumnKey(candidate)]; taken {
			for suffix := 2; ; suffix++ {
				candidate = fmt.Sprintf("%s (%d)", person.Name, suffix)
				key := splitwisecsv.PersonColumnKey(candidate)
				if _, inReserved := reserved[key]; !inReserved {
					if _, inUsed := used[key]; !inUsed {
						break
					}
				}
			}
		}
		used[splitwisecsv.PersonColumnKey(candidate)] = struct{}{}
		names = append(names, candidate)
	}

	return names
}

func exportRows(entries []domainexpense.Expense, people []domainuser.User) []splitwisecsv.Row {
	rows := make([]splitwisecsv.Row, 0, len(entries))
	for _, entry := range entries {
		if entry.IsConversion() {
			rows = append(rows, conversionRows(entry, people)...)
			continue
		}
		row := splitwisecsv.Row{
			Date:        entry.Date,
			Description: entry.Description,
			Category:    exportCategory(entry),
			Cost:        domainmoney.FormatDecimal(entry.TotalMinor, entry.Currency),
			Currency:    entry.Currency.String(),
			Nets:        netColumns(entryNets(entry), people, entry.Currency),
			IsPayment:   entry.IsPayment(),
		}
		rows = append(rows, row)
	}

	return rows
}

// conversionRows writes one conversion leg as the pairwise payments behind it: a
// payment row carries one sender and one receiver, so a leg with several of
// either becomes several rows whose nets still add up to the leg's nets.
func conversionRows(entry domainexpense.Expense, people []domainuser.User) []splitwisecsv.Row {
	debts := ledger.SimplifyDebts(entryNets(entry), entry.Currency)
	rows := make([]splitwisecsv.Row, 0, len(debts))
	for _, debt := range debts {
		pair := map[ledger.PersonID]int64{debt.From: -debt.AmountMinor, debt.To: debt.AmountMinor}
		rows = append(rows, splitwisecsv.Row{
			Date:        entry.Date,
			Description: entry.Description,
			Category:    exportCategory(entry),
			Cost:        domainmoney.FormatDecimal(debt.AmountMinor, entry.Currency),
			Currency:    entry.Currency.String(),
			Nets:        netColumns(pair, people, entry.Currency),
			IsPayment:   true,
		})
	}

	return rows
}

func entryNets(entry domainexpense.Expense) map[ledger.PersonID]int64 {
	nets := make(map[ledger.PersonID]int64, len(entry.Payers)+len(entry.Shares))
	for _, payer := range entry.Payers {
		nets[ledger.PersonID(payer.Person.ID.String())] += payer.PaidMinor
	}
	for _, share := range entry.Shares {
		nets[ledger.PersonID(share.Person.ID.String())] -= share.OwedMinor
	}

	return nets
}

func netColumns(nets map[ledger.PersonID]int64, people []domainuser.User, currency domainmoney.Currency) []string {
	columns := make([]string, 0, len(people))
	for _, person := range people {
		columns = append(columns, domainmoney.FormatDecimal(nets[ledger.PersonID(person.ID.String())], currency))
	}

	return columns
}

func exportCategory(entry domainexpense.Expense) string {
	if entry.IsPayment() || entry.IsConversion() {
		return paymentLabel
	}
	if found, ok := domaincategory.ByID(entry.Category); ok {
		return found.Label
	}

	return "General"
}

func countPayments(rows []splitwisecsv.Row) int {
	count := 0
	for _, row := range rows {
		if row.IsPayment {
			count++
		}
	}

	return count
}

func fileCurrencies(rows []splitwisecsv.Row) []string {
	seen := make(map[string]struct{}, len(rows))
	currencies := make([]string, 0, len(rows))
	for _, row := range rows {
		code := strings.ToUpper(strings.TrimSpace(row.Currency))
		if _, ok := seen[code]; ok {
			continue
		}
		seen[code] = struct{}{}
		currencies = append(currencies, code)
	}
	slices.Sort(currencies)

	return currencies
}

func previewPayerColumns(people []string, nets []string) []string {
	payers := make([]string, 0, len(people))
	for index, column := range people {
		if index >= len(nets) {
			break
		}
		net, ok := new(big.Rat).SetString(strings.TrimSpace(nets[index]))
		if ok && net.Sign() > 0 {
			payers = append(payers, strings.TrimSpace(column))
		}
	}
	if len(payers) == 0 {
		for _, column := range people {
			payers = append(payers, strings.TrimSpace(column))
		}
	}

	return payers
}

func suggestMapping(columns []string, group domaingroup.Group) []SuggestedMapping {
	suggested := make([]SuggestedMapping, 0, len(columns))
	for _, column := range columns {
		suggested = append(suggested, SuggestedMapping{
			Column:   column,
			PersonID: matchMember(column, group),
		})
	}

	return suggested
}

func matchMember(column string, group domaingroup.Group) uuid.UUID {
	name := strings.ToLower(strings.TrimSpace(column))
	matches := make([]uuid.UUID, 0, 1)
	for _, member := range group.Members {
		if strings.ToLower(strings.TrimSpace(member.User.Name)) == name {
			matches = append(matches, member.User.ID)
		}
	}
	if len(matches) != 1 {
		return uuid.Nil
	}

	return matches[0]
}

func memberUsers(group domaingroup.Group) []domainuser.User {
	people := make([]domainuser.User, 0, len(group.Members))
	for _, member := range group.Members {
		people = append(people, member.User)
	}

	return people
}

func personName(columns []string, people []uuid.UUID, personID uuid.UUID) string {
	for index, id := range people {
		if id == personID && index < len(columns) {
			return strings.TrimSpace(columns[index])
		}
	}

	return personID.String()
}

func slugify(name string) string {
	var slug strings.Builder
	pendingDash := false
	for _, char := range strings.ToLower(name) {
		switch {
		case char >= 'a' && char <= 'z', char >= '0' && char <= '9':
			if pendingDash && slug.Len() > 0 {
				slug.WriteByte('-')
			}
			pendingDash = false
			slug.WriteRune(char)
		default:
			pendingDash = true
		}
	}
	trimmed := strings.Trim(slug.String(), "-")
	if trimmed == "" {
		return groupSlug
	}
	if len(trimmed) > maxSlugLength {
		trimmed = strings.Trim(trimmed[:maxSlugLength], "-")
	}

	return trimmed
}

func dateOnly(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}
