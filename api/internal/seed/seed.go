// Package seed writes sample data through the services, so every row it makes
// carries the activity, members and ledger entries the app itself would
// produce. The local development command seeds the dev person with it, and the
// App Review command seeds the one person a reviewer signs in as.
package seed

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
)

// ErrAlreadySeeded means the person already has a group, so a seed would
// duplicate the data instead of building it.
var ErrAlreadySeeded = errors.New("the person already has groups")

// selfName keys the person being seeded in a plan, so one plan shape serves the
// dev person and the App Review person without naming either.
const selfName = "me"

type GroupWriter interface {
	ListGroups(ctx context.Context, input groupservice.ListGroupsInput) (groupservice.ListGroupsOutput, error)
	CreateGroup(ctx context.Context, input groupservice.CreateGroupInput) (groupservice.CreateGroupOutput, error)
	UpdateGroup(ctx context.Context, input groupservice.UpdateGroupInput) (groupservice.UpdateGroupOutput, error)
}

type ExpenseWriter interface {
	CreateExpense(ctx context.Context, input expenseservice.CreateExpenseInput) (domainexpense.Expense, error)
	CreatePayment(ctx context.Context, input expenseservice.CreatePaymentInput) (domainexpense.Expense, error)
	AddComment(ctx context.Context, input expenseservice.AddCommentInput) (domainexpense.Comment, error)
	DeleteExpense(ctx context.Context, input expenseservice.DeleteExpenseInput) (domainexpense.Expense, error)
}

type ConversionWriter interface {
	Create(ctx context.Context, input conversionservice.Input) (conversionservice.Conversion, error)
}

// Deps are the services a seed writes through. A nil Conversions leaves the
// plan's conversions out, which is what a caller without exchange rates wants.
type Deps struct {
	Groups      GroupWriter
	Expenses    ExpenseWriter
	Conversions ConversionWriter
	Now         func() time.Time
}

// Report counts what one seed wrote.
type Report struct {
	Groups      int
	Expenses    int
	Payments    int
	Comments    int
	Conversions int
}

type groupPlan struct {
	key            string
	name           string
	kind           domaingroup.Kind
	currency       domainmoney.Currency
	members        []string
	simplifyDebts  *bool
	defaultWeights []weightPlan
}

type weightPlan struct {
	name   string
	weight int32
}

type conversionPlan struct {
	group    string
	currency domainmoney.Currency
}

type plan struct {
	groups      []groupPlan
	expenses    []expenseFixture
	payments    []paymentFixture
	conversions []conversionPlan
}

type seeder struct {
	ctx    context.Context
	actor  domainuser.User
	anchor time.Time
	deps   Deps
	groups map[string]domaingroup.Group
	people map[string]uuid.UUID
	report Report
}

func run(ctx context.Context, deps Deps, actor domainuser.User, planned plan) (Report, error) {
	existing, err := deps.Groups.ListGroups(ctx, groupservice.ListGroupsInput{UserID: actor.ID})
	if err != nil {
		return Report{}, fmt.Errorf("list groups: %w", err)
	}
	if len(existing.Groups) > 0 {
		return Report{}, ErrAlreadySeeded
	}

	now := time.Now().UTC()
	if deps.Now != nil {
		now = deps.Now().UTC()
	}

	s := &seeder{
		ctx:    ctx,
		actor:  actor,
		anchor: dayStart(now),
		deps:   deps,
		groups: map[string]domaingroup.Group{},
		people: map[string]uuid.UUID{},
	}

	if err := s.createGroups(planned.groups); err != nil {
		return Report{}, err
	}
	if err := s.createExpenses(planned.expenses); err != nil {
		return Report{}, err
	}
	if err := s.createPayments(planned.payments); err != nil {
		return Report{}, err
	}
	if err := s.createConversions(planned.conversions); err != nil {
		return Report{}, err
	}

	s.report.Groups = len(s.groups)

	return s.report, nil
}

func (s *seeder) createGroups(planned []groupPlan) error {
	for _, group := range planned {
		members := make([]groupservice.MemberSpec, 0, len(group.members))
		for _, name := range group.members {
			members = append(members, s.memberSpec(name))
		}

		created, err := s.deps.Groups.CreateGroup(s.ctx, groupservice.CreateGroupInput{
			User:            s.actor,
			Name:            group.name,
			Kind:            string(group.kind),
			DefaultCurrency: string(group.currency),
			Members:         members,
		})
		if err != nil {
			return fmt.Errorf("create group %q: %w", group.name, err)
		}
		s.groups[group.key] = created.Group
		for _, member := range created.Group.Members {
			if member.User.ID == s.actor.ID {
				continue
			}
			if _, ok := s.people[member.User.Name]; !ok {
				s.people[member.User.Name] = member.User.ID
			}
		}
	}

	for _, group := range planned {
		if group.simplifyDebts == nil && len(group.defaultWeights) == 0 {
			continue
		}
		if err := s.applyGroupSettings(group); err != nil {
			return err
		}
	}

	return nil
}

func (s *seeder) applyGroupSettings(group groupPlan) error {
	created, ok := s.groups[group.key]
	if !ok {
		return fmt.Errorf("group %q missing after create", group.name)
	}

	weights := make([]domaingroup.MemberWeight, 0, len(group.defaultWeights))
	for _, weight := range group.defaultWeights {
		weights = append(weights, domaingroup.MemberWeight{
			PersonID: s.personID(weight.name),
			Weight:   weight.weight,
		})
	}

	input := groupservice.UpdateGroupInput{
		UserID:        s.actor.ID,
		GroupID:       created.ID,
		SimplifyDebts: group.simplifyDebts,
	}
	if len(weights) > 0 {
		input.DefaultWeights = &weights
	}
	if _, err := s.deps.Groups.UpdateGroup(s.ctx, input); err != nil {
		return fmt.Errorf("update group %q: %w", group.name, err)
	}

	return nil
}

func (s *seeder) memberSpec(name string) groupservice.MemberSpec {
	if name == selfName {
		return groupservice.MemberSpec{PersonID: s.actor.ID}
	}
	if id, ok := s.people[name]; ok {
		return groupservice.MemberSpec{PersonID: id}
	}

	return groupservice.MemberSpec{Name: name}
}

func (s *seeder) personID(name string) uuid.UUID {
	if name == selfName {
		return s.actor.ID
	}

	return s.people[name]
}

func (s *seeder) createExpenses(fixtures []expenseFixture) error {
	for _, fixture := range fixtures {
		created, err := s.deps.Expenses.CreateExpense(s.ctx, expenseservice.CreateExpenseInput{
			Actor:   s.actor,
			Expense: s.expenseInput(fixture),
		})
		if err != nil {
			return fmt.Errorf("create expense %q: %w", fixture.description, err)
		}
		s.report.Expenses++

		if err := s.addComments(created.ID, fixture.comments); err != nil {
			return err
		}
		if fixture.deleted {
			if _, err := s.deps.Expenses.DeleteExpense(s.ctx, expenseservice.DeleteExpenseInput{
				Actor:     s.actor,
				ExpenseID: created.ID,
			}); err != nil {
				return fmt.Errorf("delete expense %q: %w", fixture.description, err)
			}
		}
	}

	return nil
}

func (s *seeder) expenseInput(fixture expenseFixture) domainexpense.Input {
	group := s.groups[fixture.group]
	currency := fixture.currency
	if currency == "" {
		currency = group.DefaultCurrency
	}
	payers := make([]domainexpense.Payer, 0, len(fixture.payers))
	var paidSoFar int64
	for _, payer := range fixture.payers {
		amount := payer.minor
		if amount == 0 {
			amount = fixture.total - paidSoFar
		}
		paidSoFar += amount
		payers = append(payers, domainexpense.Payer{
			Person:    domainuser.User{ID: s.personID(payer.name), Name: payer.name},
			PaidMinor: amount,
		})
	}
	participants := make([]domainexpense.Participant, 0, len(fixture.participants))
	for _, participant := range fixture.participants {
		participants = append(participants, domainexpense.Participant{
			PersonID: s.personID(participant.name),
			Value:    participant.value,
		})
	}
	items := make([]domainexpense.ItemInput, 0, len(fixture.items))
	for _, item := range fixture.items {
		personIDs := make([]uuid.UUID, 0, len(item.people))
		for _, name := range item.people {
			personIDs = append(personIDs, s.personID(name))
		}
		items = append(items, domainexpense.ItemInput{
			Name:        item.name,
			AmountMinor: item.minor,
			PersonIDs:   personIDs,
		})
	}

	return domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     group.ID,
		Description: fixture.description,
		Category:    fixture.category,
		Currency:    currency,
		TotalMinor:  fixture.total,
		Date:        s.fixtureDate(fixture),
		Notes:       fixture.notes,
		Payers:      payers,
		Repeat:      fixture.repeat,
		Split: domainexpense.SplitInput{
			Method:       fixture.method,
			Participants: participants,
			Items:        items,
			ExtrasMinor:  fixture.extras,
		},
	}
}

func (s *seeder) createPayments(fixtures []paymentFixture) error {
	for _, fixture := range fixtures {
		group := s.groups[fixture.group]
		if _, err := s.deps.Expenses.CreatePayment(s.ctx, expenseservice.CreatePaymentInput{
			Actor: s.actor,
			Payment: domainexpense.PaymentInput{
				GroupID:      group.ID,
				FromPersonID: s.personID(fixture.from),
				ToPersonID:   s.personID(fixture.to),
				Currency:     group.DefaultCurrency,
				AmountMinor:  fixture.amount,
				Date:         dayStart(s.anchor.AddDate(0, 0, -fixture.daysAgo)),
				Notes:        fixture.notes,
			},
		}); err != nil {
			return fmt.Errorf("create payment from %s to %s: %w", fixture.from, fixture.to, err)
		}
		s.report.Payments++
	}

	return nil
}

func (s *seeder) createConversions(planned []conversionPlan) error {
	for _, conversion := range planned {
		if s.deps.Conversions == nil {
			log.Printf("skip conversion of %q: no exchange rates", conversion.group)
			continue
		}
		group := s.groups[conversion.group]
		if _, err := s.deps.Conversions.Create(s.ctx, conversionservice.Input{
			Actor:    s.actor,
			GroupID:  group.ID,
			Currency: conversion.currency,
		}); err != nil {
			return fmt.Errorf("convert group %q to %s: %w", conversion.group, conversion.currency, err)
		}
		s.report.Conversions++
	}

	return nil
}

func (s *seeder) addComments(expenseID uuid.UUID, bodies []string) error {
	for _, body := range bodies {
		if _, err := s.deps.Expenses.AddComment(s.ctx, expenseservice.AddCommentInput{
			Actor:     s.actor,
			ExpenseID: expenseID,
			Body:      body,
		}); err != nil {
			return fmt.Errorf("add comment: %w", err)
		}
		s.report.Comments++
	}

	return nil
}

func (s *seeder) fixtureDate(fixture expenseFixture) time.Time {
	if fixture.atMonthStart {
		return monthStart(s.anchor)
	}

	return dayStart(s.anchor.AddDate(0, 0, -fixture.daysAgo))
}

func monthStart(anchor time.Time) time.Time {
	return time.Date(anchor.Year(), anchor.Month(), 1, 0, 0, 0, 0, time.UTC)
}

func dayStart(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}

// The fixture helpers keep a plan short: a split is a list of names, amounts or
// weights, and one payer paid the rest of the total.
type expenseFixture struct {
	group        string
	daysAgo      int
	atMonthStart bool
	description  string
	category     domaincategory.ID
	currency     domainmoney.Currency
	total        int64
	payers       []payerFixture
	method       domainsplit.Method
	participants []participantFixture
	items        []itemFixture
	extras       int64
	notes        string
	comments     []string
	repeat       domainexpense.Repeat
	deleted      bool
}

type payerFixture struct {
	name  string
	minor int64
}

type participantFixture struct {
	name  string
	value string
}

type itemFixture struct {
	name   string
	minor  int64
	people []string
}

type amountFixture struct {
	name  string
	minor int64
}

type valueFixture struct {
	name  string
	value string
}

type paymentFixture struct {
	group   string
	daysAgo int
	from    string
	to      string
	amount  int64
	notes   string
}
