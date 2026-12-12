package mcp

import (
	"context"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
)

type PayerArg struct {
	Person string `json:"person" jsonschema:"Who paid: an id, an exact name, an email, or me."`
	Amount string `json:"amount" jsonschema:"How much they paid as a decimal string in the expense currency, for example \"84.20\". Payers must add up to the total."`
}

type ParticipantArg struct {
	Person string `json:"person" jsonschema:"A participant: an id, an exact name, an email, or me."`
	Value  string `json:"value,omitempty" jsonschema:"The method's per-person value: the amount for exact and adjustment as a decimal string, the percentage for percent, the weight for shares. Omit for equal and itemized."`
}

type ItemArg struct {
	Name   string   `json:"name" jsonschema:"The line's label, for example \"Pasta\"."`
	Amount string   `json:"amount" jsonschema:"The line total as a decimal string in the expense currency."`
	People []string `json:"people,omitempty" jsonschema:"Who shared the line: ids, exact names, emails or me. Defaults to every participant (live group members when none are named)."`
}

type addExpenseArgs struct {
	Description    string           `json:"description" jsonschema:"What the cost was, 1 to 200 characters, for example \"Dinner at Lupa\"."`
	Amount         string           `json:"amount" jsonschema:"The total as a decimal string in the expense currency, for example \"84.20\"."`
	Group          string           `json:"group,omitempty" jsonschema:"The group id or exact name. Omit for a direct expense between friends."`
	Currency       string           `json:"currency,omitempty" jsonschema:"ISO 4217 code such as EUR. Defaults to the group currency, else your own default currency."`
	Date           string           `json:"date,omitempty" jsonschema:"The date as YYYY-MM-DD. Defaults to today."`
	Category       string           `json:"category,omitempty" jsonschema:"A category id or label such as dining. Defaults to the category guessed from the description."`
	Notes          string           `json:"notes,omitempty" jsonschema:"Free-text notes."`
	Payers         []PayerArg       `json:"payers,omitempty" jsonschema:"Who paid. Defaults to you paying the full amount."`
	Method         string           `json:"method,omitempty" jsonschema:"equal, exact, percent, shares, adjustment or itemized. For a group expense the group default split applies only when both method and participants are omitted; an explicit participants list without a method splits equally; shares without participants uses the group weights; exact, percent and adjustment need participant values. Omitted for a direct expense defaults to equal."`
	Participants   []ParticipantArg `json:"participants,omitempty" jsonschema:"Who shares the cost. When both method and participants are omitted, defaults to the group default split over its live members; with method shares and no participants, the live members with the group weights; an explicit list without a method splits equally, and exact, percent and adjustment need a value for each participant. For a direct expense, defaults to you and the people you name."`
	Items          []ItemArg        `json:"items,omitempty" jsonschema:"Itemized lines, required for method itemized."`
	Extras         string           `json:"extras,omitempty" jsonschema:"Tax, tip and fees added on top of the itemized lines, as a decimal string."`
	Repeat         string           `json:"repeat,omitempty" jsonschema:"none, weekly, biweekly, monthly or yearly. Defaults to none."`
	LeaveUnclaimed bool             `json:"leave_unclaimed,omitempty" jsonschema:"Leave an itemized line that names nobody unclaimed, so the group's members claim it later, instead of sharing it over every participant. Group expenses that do not repeat only."`
	DryRun         bool             `json:"dry_run,omitempty" jsonschema:"When true the shares are computed and returned but nothing is saved."`
}

type updateExpenseArgs struct {
	ExpenseID      string           `json:"expense_id" jsonschema:"The expense id, as returned by list_expenses or add_expense."`
	Description    *string          `json:"description,omitempty" jsonschema:"A new description."`
	Amount         *string          `json:"amount,omitempty" jsonschema:"A new total as a decimal string in the expense currency."`
	Group          *string          `json:"group,omitempty" jsonschema:"Move the expense to this group by id or exact name; an empty string makes it a direct expense."`
	Currency       *string          `json:"currency,omitempty" jsonschema:"A new ISO 4217 currency code."`
	Date           *string          `json:"date,omitempty" jsonschema:"A new date as YYYY-MM-DD."`
	Category       *string          `json:"category,omitempty" jsonschema:"A new category id or label."`
	Notes          *string          `json:"notes,omitempty" jsonschema:"New notes; an empty string clears them."`
	Payers         []PayerArg       `json:"payers,omitempty" jsonschema:"Replacement payers. Omit to keep them, which follows a new total when only one person paid."`
	Method         *string          `json:"method,omitempty" jsonschema:"A new split method."`
	Participants   []ParticipantArg `json:"participants,omitempty" jsonschema:"Replacement participants. Omit to keep them."`
	Items          []ItemArg        `json:"items,omitempty" jsonschema:"Replacement itemized lines. Omit to keep them."`
	Extras         *string          `json:"extras,omitempty" jsonschema:"Replacement extras as a decimal string."`
	Repeat         *string          `json:"repeat,omitempty" jsonschema:"A new repeat: none, weekly, biweekly, monthly or yearly."`
	LeaveUnclaimed bool             `json:"leave_unclaimed,omitempty" jsonschema:"Leave a replacement line that names nobody unclaimed, so the group's members claim it later, instead of sharing it over every participant. Group expenses that do not repeat only."`
	DryRun         bool             `json:"dry_run,omitempty" jsonschema:"When true the shares are recomputed and returned but nothing is saved."`
}

// expenseScope resolves the group and currency of an expense: the group when
// one is named, its default currency, else the caller's default currency.
func (t *toolset) expenseScope(ctx context.Context, c *call, groupRef, currencyRef string) (domaingroup.Group, money.Currency, error) {
	var group domaingroup.Group
	if trimmed := strings.TrimSpace(groupRef); trimmed != "" {
		resolved, err := c.resolver.group(ctx, trimmed)
		if err != nil {
			return domaingroup.Group{}, "", err
		}
		group = resolved
	}
	if trimmed := strings.TrimSpace(currencyRef); trimmed != "" {
		currency, err := money.ParseCurrency(trimmed)
		if err != nil {
			return domaingroup.Group{}, "", badArgErrorf("currency %q is not an ISO 4217 code such as USD or EUR", trimmed)
		}

		return group, currency, nil
	}
	if group.ID != uuid.Nil {
		return group, group.DefaultCurrency, nil
	}
	currency, err := money.ParseCurrency(c.actor.NormalizedDefaultCurrency())
	if err != nil {
		return domaingroup.Group{}, "", badArgErrorf("your default currency %q is not an ISO 4217 code", c.actor.DefaultCurrency)
	}

	return group, currency, nil
}

func (t *toolset) buildNewExpense(ctx context.Context, c *call, in addExpenseArgs) (domainexpense.Input, error) {
	group, currency, err := t.expenseScope(ctx, c, in.Group, in.Currency)
	if err != nil {
		return domainexpense.Input{}, err
	}
	total, err := parseAmount(in.Amount, currency)
	if err != nil {
		return domainexpense.Input{}, err
	}
	date, err := parseDate(in.Date)
	if err != nil {
		return domainexpense.Input{}, err
	}
	methodGiven := strings.TrimSpace(in.Method) != ""
	method, err := parseMethod(in.Method)
	if err != nil {
		return domainexpense.Input{}, err
	}
	category, err := optionalExpenseCategory(in.Category)
	if err != nil {
		return domainexpense.Input{}, err
	}
	repeat, err := domainexpense.ParseRepeat(in.Repeat)
	if err != nil {
		return domainexpense.Input{}, badArgErrorf("repeat must be none, weekly, biweekly, monthly or yearly")
	}
	extras, err := parseOptionalAmount(in.Extras, currency)
	if err != nil {
		return domainexpense.Input{}, err
	}
	payers, err := c.resolvePayers(ctx, in.Payers, currency, total)
	if err != nil {
		return domainexpense.Input{}, err
	}
	participants, err := c.resolveParticipants(ctx, in.Participants, method, currency)
	if err != nil {
		return domainexpense.Input{}, err
	}
	itemPeople := participants
	if len(itemPeople) == 0 {
		itemPeople = c.defaultParticipantsFor(group, payers, nil)
	}
	items, err := c.resolveItems(ctx, in.Items, currency, participantIDs(itemPeople), in.LeaveUnclaimed)
	if err != nil {
		return domainexpense.Input{}, err
	}
	if len(participants) == 0 && method != domainsplit.MethodItemized {
		named := make([]domainuser.User, 0, len(items))
		for _, item := range items {
			for _, personID := range item.PersonIDs {
				if person, ok := c.resolver.knownPerson(personID); ok {
					named = appendUniquePerson(named, person)
				}
			}
		}
		if group.ID != uuid.Nil && !methodGiven {
			var defaultMethod domainsplit.Method
			participants, defaultMethod = groupDefaultParticipants(group)
			method = defaultMethod
		} else if group.ID != uuid.Nil && method == domainsplit.MethodShares {
			participants = groupSharesParticipants(group)
		} else {
			participants = c.defaultParticipantsFor(group, payers, named)
		}
	}

	return domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     group.ID,
		Description: in.Description,
		Category:    category,
		Currency:    currency,
		TotalMinor:  total,
		Date:        date,
		Notes:       in.Notes,
		Payers:      payers,
		Split: domainexpense.SplitInput{
			Method:       method,
			Participants: participants,
			Items:        items,
			ExtrasMinor:  extras,
		},
		Repeat: repeat,
	}, nil
}

// resolveParticipants resolves the participants the call names, and returns nil
// when it names none so the caller applies the defaults.
func (c *call) resolveParticipants(ctx context.Context, args []ParticipantArg, method domainsplit.Method, currency money.Currency) ([]domainexpense.Participant, error) {
	if len(args) == 0 {
		return nil, nil
	}
	participants := make([]domainexpense.Participant, 0, len(args))
	seen := make(map[uuid.UUID]struct{}, len(args))
	for _, arg := range args {
		person, err := c.resolver.person(ctx, arg.Person)
		if err != nil {
			return nil, err
		}
		if _, exists := seen[person.ID]; exists {
			return nil, badArgErrorf("participant %q is listed twice", person.NormalizedName())
		}
		seen[person.ID] = struct{}{}
		value, err := splitValue(method, arg.Value, currency)
		if err != nil {
			return nil, err
		}
		participants = append(participants, domainexpense.Participant{PersonID: person.ID, Value: value})
	}

	return participants, nil
}

// defaultParticipantsFor is who shares a cost when the call names nobody: every
// live group member, else the caller plus the people named as payers and item
// assignees.
func (c *call) defaultParticipantsFor(group domaingroup.Group, payers []domainexpense.Payer, named []domainuser.User) []domainexpense.Participant {
	people := make([]domainuser.User, 0, len(group.Members)+len(payers)+len(named)+1)
	if group.ID != uuid.Nil {
		for _, member := range group.LiveMembers() {
			people = append(people, member.User)
		}
	} else {
		people = append(people, c.actor)
	}
	for _, payer := range payers {
		people = appendUniquePerson(people, payer.Person)
	}
	for _, person := range named {
		people = appendUniquePerson(people, person)
	}
	participants := make([]domainexpense.Participant, 0, len(people))
	for _, person := range people {
		participants = append(participants, domainexpense.Participant{PersonID: person.ID})
	}

	return participants
}

func groupDefaultParticipants(group domaingroup.Group) ([]domainexpense.Participant, domainsplit.Method) {
	split := group.DefaultSplit()

	return defaultSplitParticipants(split), split.Method
}

func groupSharesParticipants(group domaingroup.Group) []domainexpense.Participant {
	split := group.DefaultSplit()
	if split.Method == domainsplit.MethodShares {
		return defaultSplitParticipants(split)
	}
	live := group.LiveMembers()
	participants := make([]domainexpense.Participant, 0, len(live))
	for _, member := range live {
		participants = append(participants, domainexpense.Participant{PersonID: member.User.ID, Value: "1"})
	}

	return participants
}

func defaultSplitParticipants(split domaingroup.DefaultSplit) []domainexpense.Participant {
	participants := make([]domainexpense.Participant, 0, len(split.Participants))
	for _, participant := range split.Participants {
		value := ""
		if participant.Weight != nil {
			value = strconv.FormatInt(int64(*participant.Weight), 10)
		}
		participants = append(participants, domainexpense.Participant{PersonID: participant.PersonID, Value: value})
	}

	return participants
}

func participantIDs(participants []domainexpense.Participant) []uuid.UUID {
	ids := make([]uuid.UUID, 0, len(participants))
	for _, participant := range participants {
		ids = append(ids, participant.PersonID)
	}

	return ids
}

func (c *call) resolvePayers(ctx context.Context, args []PayerArg, currency money.Currency, total int64) ([]domainexpense.Payer, error) {
	if len(args) == 0 {
		return []domainexpense.Payer{{Person: c.actor, PaidMinor: total}}, nil
	}
	payers := make([]domainexpense.Payer, 0, len(args))
	seen := make(map[uuid.UUID]struct{}, len(args))
	for _, arg := range args {
		person, err := c.resolver.person(ctx, arg.Person)
		if err != nil {
			return nil, err
		}
		if _, exists := seen[person.ID]; exists {
			return nil, badArgErrorf("payer %q is listed twice", person.NormalizedName())
		}
		seen[person.ID] = struct{}{}
		amount, err := parseAmount(arg.Amount, currency)
		if err != nil {
			return nil, err
		}
		payers = append(payers, domainexpense.Payer{Person: person, PaidMinor: amount})
	}

	return payers, nil
}

// resolveItems resolves itemized lines; a line that names nobody is shared by
// everyone the expense is for, unless the call asks to leave it unclaimed for
// the group's members to claim.
func (c *call) resolveItems(ctx context.Context, args []ItemArg, currency money.Currency, defaultPeople []uuid.UUID, leaveUnclaimed bool) ([]domainexpense.ItemInput, error) {
	if len(args) == 0 {
		return nil, nil
	}
	items := make([]domainexpense.ItemInput, 0, len(args))
	for _, arg := range args {
		amount, err := parseAmount(arg.Amount, currency)
		if err != nil {
			return nil, err
		}
		personIDs := make([]uuid.UUID, 0, len(arg.People))
		for _, ref := range arg.People {
			person, resolveErr := c.resolver.person(ctx, ref)
			if resolveErr != nil {
				return nil, resolveErr
			}
			personIDs = append(personIDs, person.ID)
		}
		if len(personIDs) == 0 && !leaveUnclaimed {
			personIDs = append(personIDs, defaultPeople...)
		}
		items = append(items, domainexpense.ItemInput{
			Name:        arg.Name,
			AmountMinor: amount,
			PersonIDs:   personIDs,
		})
	}

	return items, nil
}

func appendUniquePerson(people []domainuser.User, person domainuser.User) []domainuser.User {
	if person.ID == uuid.Nil {
		return people
	}
	for _, existing := range people {
		if existing.ID == person.ID {
			return people
		}
	}

	return append(people, person)
}

// buildUpdatedExpense starts from the stored expense and applies the fields the
// call passes, so an agent can change one thing without restating the rest.
func (t *toolset) buildUpdatedExpense(ctx context.Context, c *call, in updateExpenseArgs) (domainexpense.Input, error) {
	expenseID, err := parseExpenseID(in.ExpenseID)
	if err != nil {
		return domainexpense.Input{}, err
	}
	existing, err := t.services.Expenses.GetExpense(ctx, expenseservice.GetExpenseInput{Actor: c.actor, ExpenseID: expenseID})
	if err != nil {
		return domainexpense.Input{}, err
	}
	if existing.IsConversion() {
		return domainexpense.Input{}, badArgErrorf("expense_id %q is part of a currency conversion: undo the conversion instead of editing its ledger entry", in.ExpenseID)
	}
	if existing.IsPayment() {
		return domainexpense.Input{}, badArgErrorf("expense_id %q is a recorded payment: delete it with delete_expense and record the corrected payment with record_payment", in.ExpenseID)
	}

	currency := existing.Currency
	if in.Currency != nil {
		parsed, parseErr := money.ParseCurrency(*in.Currency)
		if parseErr != nil {
			return domainexpense.Input{}, badArgErrorf("currency %q is not an ISO 4217 code such as USD or EUR", strings.TrimSpace(*in.Currency))
		}
		currency = parsed
	}
	total := existing.TotalMinor
	if in.Amount != nil {
		total, err = parseAmount(*in.Amount, currency)
		if err != nil {
			return domainexpense.Input{}, err
		}
	} else if currency != existing.Currency {
		rescaled, rescaleErr := money.Rescale(existing.TotalMinor, existing.Currency, currency)
		if rescaleErr != nil {
			return domainexpense.Input{}, badArgErrorf("total %s %s does not fit %s: pass amount in %s", decimalAmount(existing.TotalMinor, existing.Currency), existing.Currency, currency, currency)
		}
		total = rescaled
	}
	date := existing.Date
	if in.Date != nil {
		date, err = parseDate(*in.Date)
		if err != nil {
			return domainexpense.Input{}, err
		}
	}
	description := existing.Description
	if in.Description != nil {
		description = *in.Description
	}
	notes := existing.Notes
	if in.Notes != nil {
		notes = *in.Notes
	}
	existingCategory := existing.Category
	if in.Category != nil {
		entry, categoryErr := category(*in.Category)
		if categoryErr != nil {
			return domainexpense.Input{}, categoryErr
		}
		existingCategory = entry.ID
	}
	method := existing.SplitMethod
	if in.Method != nil {
		method, err = parseMethod(*in.Method)
		if err != nil {
			return domainexpense.Input{}, err
		}
	}
	repeat := existing.Repeat
	if in.Repeat != nil {
		repeat, err = domainexpense.ParseRepeat(*in.Repeat)
		if err != nil {
			return domainexpense.Input{}, badArgErrorf("repeat must be none, weekly, biweekly, monthly or yearly")
		}
	}
	groupID := existing.GroupID
	if in.Group != nil {
		groupID = uuid.Nil
		if trimmed := strings.TrimSpace(*in.Group); trimmed != "" {
			group, groupErr := c.resolver.group(ctx, trimmed)
			if groupErr != nil {
				return domainexpense.Input{}, groupErr
			}
			groupID = group.ID
		}
	}
	payers, err := c.updatedPayers(ctx, existing, in, currency, total)
	if err != nil {
		return domainexpense.Input{}, err
	}
	participants, err := c.updatedParticipants(ctx, existing, in.Participants, method, currency)
	if err != nil {
		return domainexpense.Input{}, err
	}
	extras := existing.ExtrasMinor
	if in.Extras != nil {
		extras, err = parseAmount(*in.Extras, currency)
		if err != nil {
			return domainexpense.Input{}, err
		}
	} else if currency != existing.Currency {
		rescaled, rescaleErr := money.Rescale(existing.ExtrasMinor, existing.Currency, currency)
		if rescaleErr != nil {
			return domainexpense.Input{}, badArgErrorf("extras %s %s does not fit %s: pass extras in %s", decimalAmount(existing.ExtrasMinor, existing.Currency), existing.Currency, currency, currency)
		}
		extras = rescaled
	}
	itemPeople := participantIDs(participants)
	if len(itemPeople) == 0 {
		group := domaingroup.Group{}
		if groupID != uuid.Nil {
			if resolved, groupErr := c.resolver.group(ctx, groupID.String()); groupErr == nil {
				group = resolved
			}
		}
		itemPeople = participantIDs(c.defaultParticipantsFor(group, payers, nil))
	}
	items, err := c.updatedItems(ctx, existing, in.Items, currency, itemPeople, in.LeaveUnclaimed)
	if err != nil {
		return domainexpense.Input{}, err
	}

	return domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     groupID,
		Description: description,
		Category:    existingCategory,
		Currency:    currency,
		TotalMinor:  total,
		Date:        date,
		Notes:       notes,
		Payers:      payers,
		Split: domainexpense.SplitInput{
			Method:       method,
			Participants: participants,
			Items:        items,
			ExtrasMinor:  extras,
		},
		Repeat: repeat,
	}, nil
}

func (c *call) updatedPayers(ctx context.Context, existing domainexpense.Expense, in updateExpenseArgs, currency money.Currency, total int64) ([]domainexpense.Payer, error) {
	if in.Payers != nil {
		return c.resolvePayers(ctx, in.Payers, currency, total)
	}
	payers := make([]domainexpense.Payer, 0, len(existing.Payers))
	changed := in.Amount != nil || currency != existing.Currency
	for _, payer := range existing.Payers {
		amount := payer.PaidMinor
		if currency != existing.Currency && len(existing.Payers) != 1 {
			rescaled, rescaleErr := money.Rescale(payer.PaidMinor, existing.Currency, currency)
			if rescaleErr != nil {
				return nil, badArgErrorf("payer %s paid %s %s, which does not fit %s: pass payers in %s", payer.Person.NormalizedName(), decimalAmount(payer.PaidMinor, existing.Currency), existing.Currency, currency, currency)
			}
			amount = rescaled
		}
		payers = append(payers, domainexpense.Payer{Person: payer.Person, PaidMinor: amount})
	}
	if changed && len(payers) == 1 {
		payers[0].PaidMinor = total
	}

	return payers, nil
}

func (c *call) updatedParticipants(ctx context.Context, existing domainexpense.Expense, args []ParticipantArg, method domainsplit.Method, currency money.Currency) ([]domainexpense.Participant, error) {
	resolved, err := c.resolveParticipants(ctx, args, method, currency)
	if err != nil {
		return nil, err
	}
	if resolved != nil {
		return resolved, nil
	}
	participants := make([]domainexpense.Participant, 0, len(existing.Shares))
	for _, share := range existing.Shares {
		c.resolver.remember(share.Person)
		value := share.Value
		if currency != existing.Currency && (method == domainsplit.MethodExact || method == domainsplit.MethodAdjustment) {
			amount, parseErr := strconv.ParseInt(strings.TrimSpace(value), 10, 64)
			if parseErr != nil {
				return nil, badArgErrorf("participant %s value %q is not a whole number of %s minor units: pass participants in %s", share.Person.NormalizedName(), value, existing.Currency, currency)
			}
			rescaled, rescaleErr := money.Rescale(amount, existing.Currency, currency)
			if rescaleErr != nil {
				return nil, badArgErrorf("participant %s amount %s %s does not fit %s: pass participants in %s", share.Person.NormalizedName(), decimalAmount(amount, existing.Currency), existing.Currency, currency, currency)
			}
			value = strconv.FormatInt(rescaled, 10)
		}
		participants = append(participants, domainexpense.Participant{PersonID: share.Person.ID, Value: value})
	}

	return participants, nil
}

func (c *call) updatedItems(ctx context.Context, existing domainexpense.Expense, args []ItemArg, currency money.Currency, defaultPeople []uuid.UUID, leaveUnclaimed bool) ([]domainexpense.ItemInput, error) {
	if args != nil {
		return c.resolveItems(ctx, args, currency, defaultPeople, leaveUnclaimed)
	}
	items := make([]domainexpense.ItemInput, 0, len(existing.Items))
	for _, item := range existing.Items {
		amount := item.AmountMinor
		if currency != existing.Currency {
			rescaled, rescaleErr := money.Rescale(item.AmountMinor, existing.Currency, currency)
			if rescaleErr != nil {
				return nil, badArgErrorf("item %s amount %s %s does not fit %s: pass items in %s", item.Name, decimalAmount(item.AmountMinor, existing.Currency), existing.Currency, currency, currency)
			}
			amount = rescaled
		}
		personIDs := make([]uuid.UUID, 0, len(item.People))
		for _, person := range item.People {
			personIDs = append(personIDs, person.ID)
		}
		items = append(items, domainexpense.ItemInput{
			ID:          item.ID,
			Name:        item.Name,
			AmountMinor: amount,
			PersonIDs:   personIDs,
		})
	}

	return items, nil
}

func parseMethod(raw string) (domainsplit.Method, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return domainsplit.MethodEqual, nil
	}
	method, err := domainsplit.ParseMethod(trimmed)
	if err != nil {
		return "", badArgErrorf("method must be one of equal, exact, percent, shares, adjustment, itemized")
	}

	return method, nil
}

func parseDate(raw string) (time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		now := time.Now().UTC()

		return time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC), nil
	}
	date, err := time.Parse(time.DateOnly, trimmed)
	if err != nil {
		return time.Time{}, badArgErrorf("date %q must be a date in YYYY-MM-DD", trimmed)
	}

	return date, nil
}

func parseOptionalAmount(raw string, currency money.Currency) (int64, error) {
	if strings.TrimSpace(raw) == "" {
		return 0, nil
	}

	return parseAmount(raw, currency)
}

func optionalExpenseCategory(raw string) (domaincategory.ID, error) {
	if strings.TrimSpace(raw) == "" {
		return "", nil
	}
	entry, err := category(raw)
	if err != nil {
		return "", err
	}

	return entry.ID, nil
}

func parseExpenseID(raw string) (uuid.UUID, error) {
	trimmed := strings.TrimSpace(raw)
	id, err := uuid.Parse(trimmed)
	if err != nil || id == uuid.Nil {
		return uuid.Nil, badArgErrorf("expense_id %q is not an expense id: find ids with list_expenses", trimmed)
	}

	return id, nil
}
