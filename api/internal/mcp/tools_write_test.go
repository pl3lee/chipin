package mcp

import (
	"context"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
)

func TestAddFriend(t *testing.T) {
	t.Parallel()

	email := "sam@example.com"
	m := newMocks(t)
	m.people.EXPECT().AddFriend(mock.Anything, peopleservice.AddFriendInput{UserID: testActorID, Name: "Sam Chen", Email: &email}).
		Return(peopleservice.AddFriendOutput{Person: testSam()}, nil)

	result, out, err := m.toolset().addFriend(m.ctx(), m.call(t), addFriendArgs{Name: "Sam Chen", Email: " sam@example.com "})
	require.NoError(t, err)
	if diff := cmp.Diff("Added Sam Chen (sam@example.com) as a friend.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(newPersonView(testSam()), out.Person); diff != "" {
		t.Errorf("person mismatch (-want +got):\n%s", diff)
	}
}

func TestCreateGroup(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.groups.EXPECT().CreateGroup(mock.Anything, groupservice.CreateGroupInput{
		User:            testActor(),
		Name:            "Lisbon trip",
		Kind:            "trip",
		DefaultCurrency: "EUR",
		Members: []groupservice.MemberSpec{
			{PersonID: testSamID},
			{Name: "Grandma", Email: "grandma@example.com"},
		},
		ViaAgent: true,
	}).Return(groupservice.CreateGroupOutput{Group: testGroup()}, nil)

	result, out, err := m.toolset().createGroup(m.ctx(), m.call(t), createGroupArgs{
		Name:            "Lisbon trip",
		Kind:            "trip",
		DefaultCurrency: "EUR",
		Members: []MemberArg{
			{Person: "sam chen"},
			{Name: "Grandma", Email: "grandma@example.com"},
		},
	})
	require.NoError(t, err)
	if diff := cmp.Diff("Created Lisbon trip (trip, EUR, 3 members).", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(testGroupID.String(), out.Group.ID); diff != "" {
		t.Errorf("group id mismatch (-want +got):\n%s", diff)
	}
}

func TestCreateGroupRejectsMemberWithPersonAndName(t *testing.T) {
	t.Parallel()

	m := newMocks(t)

	_, _, err := m.toolset().createGroup(m.ctx(), m.call(t), createGroupArgs{
		Name:    "Trip",
		Members: []MemberArg{{Person: "Sam Chen", Name: "Grandma"}},
	})
	require.EqualError(t, err, "a member takes either person or name, not both: use person for someone you already know and name for a new placeholder")
}

func TestAddGroupMember(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.groups.EXPECT().AddMember(mock.Anything, groupservice.AddMemberInput{
		UserID:   testActorID,
		GroupID:  testGroupID,
		PersonID: testSamID,
		ViaAgent: true,
	}).Return(groupservice.AddMemberOutput{Member: domaingroup.Member{User: testSam()}}, nil)

	result, out, err := m.toolset().addGroupMember(m.ctx(), m.call(t), addGroupMemberArgs{Group: "Lisbon trip", Person: "Sam Chen"})
	require.NoError(t, err)
	if diff := cmp.Diff("Added Sam Chen to \"Lisbon trip\".", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(newGroupRefView(testGroup()), out.Group); diff != "" {
		t.Errorf("group mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(newGroupMemberView(domaingroup.Member{User: testSam()}), out.Member); diff != "" {
		t.Errorf("member mismatch (-want +got):\n%s", diff)
	}
}

func TestAddExpenseFillsDefaultsInGroup(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	wantInput := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		GroupID:     testGroupID,
		Description: "Dinner",
		Currency:    money.Currency("EUR"),
		TotalMinor:  8420,
		Date:        time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: testActor(), PaidMinor: 8420}},
		Split: domainexpense.SplitInput{
			Method: domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{
				{PersonID: testActorID},
				{PersonID: testSamID},
				{PersonID: testGrandmaID},
			},
		},
		Repeat: domainexpense.RepeatNone,
	}
	m.expenses.EXPECT().CreateExpense(mock.Anything, expenseservice.CreateExpenseInput{
		Actor:    testActor(),
		ViaAgent: true,
		Expense:  wantInput,
	}).Return(testExpense(), nil)

	result, out, err := m.toolset().addExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "84.20",
		Group:       "Lisbon trip",
		Date:        "2026-11-20",
	})
	require.NoError(t, err)
	wantSentence := "Added \"Dinner\" 84.20 EUR in Lisbon trip: you paid; shares: you 28.06, Sam Chen 28.07, Grandma 28.07."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if out.Expense == nil {
		t.Fatal("expected the saved expense in the result")
	}
	if diff := cmp.Diff("84.20", out.Total); diff != "" {
		t.Errorf("total mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(3, len(out.Shares)); diff != "" {
		t.Errorf("shares mismatch (-want +got):\n%s", diff)
	}
}

func TestAddExpenseDirectDefaultsToCallerAndNamedFriends(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	wantInput := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Taxi",
		Currency:    money.Currency("USD"),
		TotalMinor:  3000,
		Date:        time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: testSam(), PaidMinor: 3000}},
		Split: domainexpense.SplitInput{
			Method: domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{
				{PersonID: testActorID},
				{PersonID: testSamID},
			},
		},
		Repeat: domainexpense.RepeatNone,
	}
	m.expenses.EXPECT().CreateExpense(mock.Anything, expenseservice.CreateExpenseInput{Actor: testActor(), ViaAgent: true, Expense: wantInput}).
		Return(domainexpense.Expense{
			ID:          testExpenseID,
			Kind:        domainexpense.KindExpense,
			Description: "Taxi",
			Currency:    "USD",
			TotalMinor:  3000,
			SplitMethod: "equal",
			Date:        time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC),
			Payers:      []domainexpense.Payer{{Person: testSam(), PaidMinor: 3000}},
			Shares: []domainexpense.Share{
				{Person: testActor(), OwedMinor: 1500},
				{Person: testSam(), OwedMinor: 1500},
			},
			CreatedBy: testActor(),
			UpdatedBy: testActor(),
		}, nil)

	result, out, err := m.toolset().addExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Taxi",
		Amount:      "30.00",
		Date:        "2026-11-20",
		Payers:      []PayerArg{{Person: "Sam Chen", Amount: "30.00"}},
	})
	require.NoError(t, err)
	if diff := cmp.Diff("Added \"Taxi\" 30.00 USD: Sam Chen paid; 15.00 each.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("30.00", out.Expense.Total); diff != "" {
		t.Errorf("total mismatch (-want +got):\n%s", diff)
	}
}

func TestAddExpenseExactMethodConvertsValuesToMinorUnits(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam(), testJo()}}, nil)
	m.expenses.EXPECT().CreateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.CreateExpenseInput) bool {
		participants := input.Expense.Split.Participants
		return input.Expense.Split.Method == domainsplit.MethodExact &&
			len(participants) == 2 &&
			participants[0] == domainexpense.Participant{PersonID: testSamID, Value: "2807"} &&
			participants[1] == domainexpense.Participant{PersonID: testJoID, Value: "5613"}
	})).Return(testExpense(), nil)

	_, _, err := m.toolset().addExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "84.20",
		Group:       "Lisbon trip",
		Date:        "2026-11-20",
		Method:      "exact",
		Participants: []ParticipantArg{
			{Person: "Sam Chen", Value: "28.07"},
			{Person: "Jo Park", Value: "56.13"},
		},
	})
	require.NoError(t, err)
}

func TestAddExpenseDryRunComputesSharesWithoutSaving(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.expenses.EXPECT().PreviewExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.PreviewExpenseInput) bool {
		return input.Actor.ID == testActorID && input.ExpenseID == uuid.Nil && input.Expense.Description == "Dinner" && input.Expense.TotalMinor == 8420
	})).Return(expenseservice.PreviewExpenseOutput{
		Expense: domainexpense.Expense{
			GroupID:     testGroupID,
			Description: "Dinner",
			Currency:    money.Currency("EUR"),
			TotalMinor:  8420,
			Payers:      []domainexpense.Payer{{Person: testActor(), PaidMinor: 8420}},
			Shares: []domainexpense.Share{
				{Person: domainuser.User{ID: testActorID}, OwedMinor: 2806},
				{Person: domainuser.User{ID: testSamID}, OwedMinor: 2807},
				{Person: domainuser.User{ID: testGrandmaID}, OwedMinor: 2807},
			},
		},
	}, nil)

	result, out, err := m.toolset().addExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "84.20",
		Group:       "Lisbon trip",
		Date:        "2026-11-20",
		DryRun:      true,
	})
	require.NoError(t, err)
	wantSentence := "Would add \"Dinner\" 84.20 EUR in Lisbon trip: you paid; shares: you 28.06, Sam Chen 28.07, Grandma 28.07. Nothing was saved."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if !out.DryRun {
		t.Error("expected dry_run to be true")
	}
	if out.Expense != nil {
		t.Error("expected no saved expense on a dry run")
	}
	if diff := cmp.Diff([]ShareView{
		{Person: newPersonView(testActor()), Owed: "28.06"},
		{Person: newPersonView(testSam()), Owed: "28.07"},
		{Person: newPersonView(testGrandma()), Owed: "28.07"},
	}, out.Shares); diff != "" {
		t.Errorf("shares mismatch (-want +got):\n%s", diff)
	}
}

func TestAddExpenseItemizedLinesDefaultToParticipants(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.expenses.EXPECT().CreateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.CreateExpenseInput) bool {
		items := input.Expense.Split.Items
		return input.Expense.Split.Method == domainsplit.MethodItemized &&
			len(items) == 2 &&
			items[0].Name == "Pasta" &&
			items[0].AmountMinor == 2400 &&
			len(items[0].PersonIDs) == 3 &&
			items[1].AmountMinor == 620 &&
			input.Expense.Split.ExtrasMinor == 620
	})).Return(testExpense(), nil)

	_, _, err := m.toolset().addExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "84.20",
		Group:       "Lisbon trip",
		Date:        "2026-11-20",
		Method:      "itemized",
		Items: []ItemArg{
			{Name: "Pasta", Amount: "24.00"},
			{Name: "Tip", Amount: "6.20"},
		},
		Extras: "6.20",
	})
	require.NoError(t, err)
}

func TestUpdateExpenseKeepsOmittedFieldsAndFollowsSinglePayer(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, expenseservice.GetExpenseInput{Actor: testActor(), ExpenseID: testExpenseID}).
		Return(testExpense(), nil)
	m.expenses.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		expense := input.Expense
		return input.ExpenseID == testExpenseID &&
			input.ViaAgent &&
			expense.Description == "Dinner" &&
			expense.TotalMinor == 9000 &&
			expense.Payers[0].PaidMinor == 9000 &&
			expense.Currency == money.Currency("EUR") &&
			expense.GroupID == testGroupID &&
			expense.Split.Method == domainsplit.MethodEqual &&
			len(expense.Split.Participants) == 3
	})).Return(testExpense(), nil)

	amount := "90.00"
	result, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{
		ExpenseID: testExpenseID.String(),
		Amount:    &amount,
	})
	require.NoError(t, err)
	require.Contains(t, textOf(t, result), "Updated \"Dinner\" 84.20 EUR")
}

func TestUpdateExpenseChangesCurrencyKeepingNominalAmount(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(testExpense(), nil)
	m.expenses.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		return input.Expense.Currency == money.Currency("USD") && input.Expense.TotalMinor == 8420
	})).Return(testExpense(), nil)

	currency := "USD"
	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{ExpenseID: testExpenseID.String(), Currency: &currency})
	require.NoError(t, err)
}

func TestUpdateExpenseChangesCurrencyJPYToUSDWithTwoPayers(t *testing.T) {
	t.Parallel()

	existing := testExpense()
	existing.Currency = "JPY"
	existing.TotalMinor = 1000
	existing.Payers = []domainexpense.Payer{
		{Person: testActor(), PaidMinor: 600},
		{Person: testSam(), PaidMinor: 400},
	}
	existing.Shares = []domainexpense.Share{
		{Person: testActor(), OwedMinor: 500},
		{Person: testSam(), OwedMinor: 500},
	}

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	m.expenses.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		expense := input.Expense
		return expense.Currency == money.Currency("USD") &&
			expense.TotalMinor == 100000 &&
			len(expense.Payers) == 2 &&
			expense.Payers[0].PaidMinor == 60000 &&
			expense.Payers[1].PaidMinor == 40000
	})).Return(testExpense(), nil)

	currency := "USD"
	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{ExpenseID: testExpenseID.String(), Currency: &currency})
	require.NoError(t, err)
}

func TestUpdateExpenseChangesCurrencyRefusesAmountThatDoesNotFit(t *testing.T) {
	t.Parallel()

	existing := testExpense()
	existing.Currency = "USD"
	existing.TotalMinor = 1055
	existing.Payers = []domainexpense.Payer{{Person: testActor(), PaidMinor: 1055}}

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)

	currency := "JPY"
	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{ExpenseID: testExpenseID.String(), Currency: &currency})
	require.ErrorContains(t, err, "10.55 USD does not fit JPY")
	require.ErrorContains(t, err, "total 10.55 USD does not fit JPY: pass amount in JPY")
}

func TestUpdateExpenseChangesCurrencyWithExplicitAmountThatFits(t *testing.T) {
	t.Parallel()

	existing := testExpense()
	existing.Currency = "USD"
	existing.TotalMinor = 1055
	existing.Payers = []domainexpense.Payer{{Person: testActor(), PaidMinor: 1055}}

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	m.expenses.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		expense := input.Expense
		return expense.Currency == money.Currency("JPY") &&
			expense.TotalMinor == 11 &&
			len(expense.Payers) == 1 &&
			expense.Payers[0].PaidMinor == 11
	})).Return(testExpense(), nil)

	currency := "JPY"
	amount := "11"
	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{ExpenseID: testExpenseID.String(), Currency: &currency, Amount: &amount})
	require.NoError(t, err)
}

func TestUpdateExpenseChangesCurrencyWithExplicitPayers(t *testing.T) {
	t.Parallel()

	existing := testExpense()
	existing.Currency = "USD"
	existing.TotalMinor = 1000
	existing.Payers = []domainexpense.Payer{
		{Person: testActor(), PaidMinor: 600},
		{Person: testSam(), PaidMinor: 400},
	}
	existing.Shares = []domainexpense.Share{
		{Person: testActor(), OwedMinor: 500},
		{Person: testSam(), OwedMinor: 500},
	}

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	m.expenses.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		expense := input.Expense
		return expense.Currency == money.Currency("JPY") &&
			expense.TotalMinor == 10 &&
			len(expense.Payers) == 2 &&
			expense.Payers[0].PaidMinor == 6 &&
			expense.Payers[1].PaidMinor == 4
	})).Return(testExpense(), nil)

	currency := "JPY"
	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{
		ExpenseID: testExpenseID.String(),
		Currency:  &currency,
		Payers:    []PayerArg{{Person: "me", Amount: "6"}, {Person: "Sam Chen", Amount: "4"}},
	})
	require.NoError(t, err)
}

func TestUpdateExpenseSwitchToEqualWithCurrencyChangeSkipsExactValues(t *testing.T) {
	t.Parallel()

	existing := testExpense()
	existing.Currency = "USD"
	existing.TotalMinor = 2000
	existing.SplitMethod = "exact"
	existing.Payers = []domainexpense.Payer{{Person: testActor(), PaidMinor: 2000}}
	existing.Shares = []domainexpense.Share{
		{Person: testActor(), OwedMinor: 1055, Value: "1055"},
		{Person: testSam(), OwedMinor: 945, Value: "945"},
	}

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(existing, nil)
	m.expenses.EXPECT().UpdateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.UpdateExpenseInput) bool {
		expense := input.Expense
		return expense.Currency == money.Currency("JPY") &&
			expense.TotalMinor == 20 &&
			expense.Split.Method == domainsplit.MethodEqual &&
			len(expense.Payers) == 1 &&
			expense.Payers[0].PaidMinor == 20 &&
			len(expense.Split.Participants) == 2 &&
			expense.Split.Participants[0].Value == "1055" &&
			expense.Split.Participants[1].Value == "945"
	})).Return(testExpense(), nil)

	currency := "JPY"
	method := "equal"
	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{ExpenseID: testExpenseID.String(), Currency: &currency, Method: &method})
	require.NoError(t, err)
}

func TestUpdateExpenseRejectsPayment(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	payment := testExpense()
	payment.Kind = domainexpense.KindPayment
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(payment, nil)

	_, _, err := m.toolset().updateExpense(m.ctx(), m.call(t), updateExpenseArgs{ExpenseID: testExpenseID.String()})
	require.EqualError(t, err, "expense_id \""+testExpenseID.String()+"\" is a recorded payment: delete it with delete_expense and record the corrected payment with record_payment")
}

func TestDeleteAndRestoreExpense(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().DeleteExpense(mock.Anything, expenseservice.DeleteExpenseInput{Actor: testActor(), ViaAgent: true, ExpenseID: testExpenseID}).
		Return(testExpense(), nil)
	m.expenses.EXPECT().RestoreExpense(mock.Anything, expenseservice.RestoreExpenseInput{Actor: testActor(), ViaAgent: true, ExpenseID: testExpenseID}).
		Return(testExpense(), nil)
	toolset := m.toolset()
	caller := m.call(t)

	deleted, out, err := toolset.deleteExpense(m.ctx(), caller, deleteExpenseArgs{ExpenseID: testExpenseID.String()})
	require.NoError(t, err)
	require.Equal(t, "Deleted \"Dinner\" 84.20 EUR in Lisbon trip. Balances no longer count it; restore_expense brings it back.", textOf(t, deleted))
	if diff := cmp.Diff(testExpenseID.String(), out.Expense.ID); diff != "" {
		t.Errorf("deleted expense mismatch (-want +got):\n%s", diff)
	}

	restored, out, err := toolset.restoreExpense(m.ctx(), caller, deleteExpenseArgs{ExpenseID: testExpenseID.String()})
	require.NoError(t, err)
	require.Equal(t, "Restored \"Dinner\" 84.20 EUR in Lisbon trip.", textOf(t, restored))
	if diff := cmp.Diff(testExpenseID.String(), out.Expense.ID); diff != "" {
		t.Errorf("restored expense mismatch (-want +got):\n%s", diff)
	}
}

func TestRecordPayment(t *testing.T) {
	t.Parallel()

	groupID := testGroupID
	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.payments.EXPECT().CreatePayment(mock.Anything, expenseservice.CreatePaymentInput{
		Actor:    testActor(),
		ViaAgent: true,
		Payment: domainexpense.PaymentInput{
			GroupID:      testGroupID,
			FromPersonID: testActorID,
			ToPersonID:   testSamID,
			Currency:     money.Currency("EUR"),
			AmountMinor:  3000,
			Date:         time.Date(2026, 11, 21, 0, 0, 0, 0, time.UTC),
		},
	}).Return(domainexpense.Expense{
		ID:          testExpenseID,
		Kind:        domainexpense.KindPayment,
		GroupID:     groupID,
		GroupName:   "Lisbon trip",
		Description: domainexpense.PaymentDescription,
		Category:    "payment",
		Currency:    "EUR",
		TotalMinor:  3000,
		SplitMethod: "exact",
		Date:        time.Date(2026, 11, 21, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: testActor(), PaidMinor: 3000}},
		Shares:      []domainexpense.Share{{Person: testSam(), OwedMinor: 3000}},
		CreatedBy:   testActor(),
		UpdatedBy:   testActor(),
	}, nil)

	result, out, err := m.toolset().recordPayment(m.ctx(), m.call(t), recordPaymentArgs{
		Group:  "Lisbon trip",
		To:     "Sam Chen",
		Amount: "30.00",
		Date:   "2026-11-21",
	})
	require.NoError(t, err)
	if diff := cmp.Diff("Recorded payment: you paid Sam Chen 30.00 EUR in Lisbon trip.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("payment", out.Expense.Kind); diff != "" {
		t.Errorf("kind mismatch (-want +got):\n%s", diff)
	}
}

func TestRecordPaymentRejectsSamePerson(t *testing.T) {
	t.Parallel()

	m := newMocks(t)

	_, _, err := m.toolset().recordPayment(m.ctx(), m.call(t), recordPaymentArgs{From: "me", To: "me", Amount: "5.00"})
	require.EqualError(t, err, "from and to are the same person: a payment moves money between two people")
}

var _ = uuid.Nil

func testItemizedExpense() domainexpense.Expense {
	return domainexpense.Expense{
		ID:          testExpenseID,
		Kind:        domainexpense.KindExpense,
		GroupID:     testGroupID,
		GroupName:   "Lisbon trip",
		Description: "Dinner",
		Category:    "dining",
		Currency:    money.Currency("EUR"),
		TotalMinor:  5420,
		SplitMethod: domainsplit.MethodItemized,
		ExtrasMinor: 620,
		Date:        time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: testActor(), PaidMinor: 5420}},
		Shares: []domainexpense.Share{
			{Person: testActor(), OwedMinor: 2710},
			{Person: testSam(), OwedMinor: 2710},
		},
		Items: []domainexpense.Item{
			{ID: testPastaItemID, Name: "Pasta", AmountMinor: 2400, People: []domainuser.User{testSam()}},
			{ID: testWineItemID, Name: "Wine", AmountMinor: 2400},
		},
		CreatedBy: testActor(),
		UpdatedBy: testActor(),
	}
}

func withItemPerson(expense domainexpense.Expense, itemID uuid.UUID, person domainuser.User) domainexpense.Expense {
	for index := range expense.Items {
		if expense.Items[index].ID == itemID {
			expense.Items[index].People = []domainuser.User{person}
		}
	}

	return expense
}

func TestClaimItemsResolvesNamesAndIDs(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	expense := testItemizedExpense()
	m.expenses.EXPECT().GetExpense(mock.Anything, expenseservice.GetExpenseInput{Actor: testActor(), ExpenseID: testExpenseID}).Return(expense, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.expenses.EXPECT().SetItemClaim(mock.Anything, mock.MatchedBy(func(input expenseservice.ClaimItemInput) bool {
		return input.ItemID == testWineItemID && input.PersonID == testSamID && input.Claim && input.ViaAgent && input.ExpenseID == testExpenseID
	})).Return(withItemPerson(expense, testWineItemID, testSam()), nil)
	m.expenses.EXPECT().SetItemClaim(mock.Anything, mock.MatchedBy(func(input expenseservice.ClaimItemInput) bool {
		return input.ItemID == testPastaItemID && input.PersonID == testSamID && input.Claim
	})).Return(withItemPerson(withItemPerson(expense, testWineItemID, testSam()), testPastaItemID, testSam()), nil)

	result, out, err := m.toolset().claimItems(m.ctx(), m.call(t), claimItemsArgs{
		Expense: testExpenseID.String(),
		Items:   []string{" wine ", testPastaItemID.String()},
		Person:  "Sam Chen",
	})
	require.NoError(t, err)
	if diff := cmp.Diff(`Claimed "Wine" and "Pasta" for Sam Chen on "Dinner" 54.20 EUR in Lisbon trip.`, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(2, len(out.Items)); diff != "" {
		t.Errorf("lines mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]PersonView{newPersonView(testSam())}, out.Items[0].People); diff != "" {
		t.Errorf("claimed people mismatch (-want +got):\n%s", diff)
	}
}

func TestClaimItemsChangesNothingWhenALineIsMissing(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(testItemizedExpense(), nil)

	_, _, err := m.toolset().claimItems(m.ctx(), m.call(t), claimItemsArgs{
		Expense: testExpenseID.String(),
		Items:   []string{"Wine", "Nope"},
	})
	require.EqualError(t, err, `line "Nope" is not on that expense: read the line names with get_expense`)
}

func TestUnclaimItemsRemovesThePerson(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	expense := testItemizedExpense()
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(expense, nil)
	m.expenses.EXPECT().SetItemClaim(mock.Anything, mock.MatchedBy(func(input expenseservice.ClaimItemInput) bool {
		return input.ItemID == testPastaItemID && input.PersonID == testActorID && !input.Claim
	})).Return(testItemizedExpense(), nil)

	result, out, err := m.toolset().unclaimItems(m.ctx(), m.call(t), claimItemsArgs{
		Expense: testExpenseID.String(),
		Items:   []string{"Pasta"},
	})
	require.NoError(t, err)
	if diff := cmp.Diff(`Unclaimed "Pasta" for you on "Dinner" 54.20 EUR in Lisbon trip.`, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(1, len(out.Items)); diff != "" {
		t.Errorf("lines mismatch (-want +got):\n%s", diff)
	}
}

func TestAddExpenseLeaveUnclaimedKeepsNamedLinesOpen(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.expenses.EXPECT().CreateExpense(mock.Anything, mock.MatchedBy(func(input expenseservice.CreateExpenseInput) bool {
		items := input.Expense.Split.Items
		return input.Expense.Split.Method == domainsplit.MethodItemized &&
			len(items) == 2 &&
			len(items[0].PersonIDs) == 1 && items[0].PersonIDs[0] == testSamID &&
			len(items[1].PersonIDs) == 0
	})).Return(testItemizedExpense(), nil)

	_, _, err := m.toolset().addExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description:    "Dinner",
		Amount:         "54.20",
		Group:          "Lisbon trip",
		Date:           "2026-11-20",
		Method:         "itemized",
		LeaveUnclaimed: true,
		Items: []ItemArg{
			{Name: "Pasta", Amount: "24.00", People: []string{"Sam Chen"}},
			{Name: "Wine", Amount: "24.00"},
		},
		Extras: "6.20",
	})
	require.NoError(t, err)
}

func TestGetExpenseSaysWhichLinesAreUnclaimed(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, mock.Anything).Return(testItemizedExpense(), nil)
	m.expenses.EXPECT().ListComments(mock.Anything, mock.Anything).Return([]domainexpense.Comment{}, nil)

	result, _, err := m.toolset().getExpense(m.ctx(), m.call(t), getExpenseArgs{ExpenseID: testExpenseID.String()})
	require.NoError(t, err)
	want := `"Dinner" 54.20 EUR in Lisbon trip on 2026-11-20 (dining): you paid; 27.10 each; lines: "Pasta" Sam Chen, "Wine" unclaimed.`
	if diff := cmp.Diff(want, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
}

func TestCreateGroupDefaultsCurrencyToActor(t *testing.T) {
	t.Parallel()

	groupRepo := groupservice.NewGroupRepositoryMock(t)
	personRepo := groupservice.NewPersonRepositoryMock(t)
	balanceChecker := groupservice.NewBalanceCheckerMock(t)
	recorder := domainanalytics.NewRecorderMock(t)
	recorder.EXPECT().GroupCreated(mock.Anything, testActorID.String(), domainanalytics.GroupCreatedProperties{Kind: "other"}).Once()
	groupRepo.EXPECT().CreateGroup(mock.Anything, mock.MatchedBy(func(group domaingroup.Group) bool {
		return group.DefaultCurrency == "EUR"
	}), true).RunAndReturn(func(_ context.Context, group domaingroup.Group, _ bool) (domaingroup.Group, error) {
		return group, nil
	})
	realGroups := groupservice.NewGroupService(groupRepo, personRepo, balanceChecker, recorder)
	actor := testActor()
	actor.DefaultCurrency = "EUR"
	ts := &toolset{services: Services{Groups: realGroups}}
	ctx := WithPrincipal(context.Background(), Principal{User: actor, Scopes: domainoauth.AllScopes()})
	caller, err := ts.newCall(ctx)
	require.NoError(t, err)

	result, out, err := ts.createGroup(ctx, caller, createGroupArgs{Name: "Flat"})
	require.NoError(t, err)
	_ = result
	require.Equal(t, "EUR", out.Group.DefaultCurrency)
}

func TestRecordPaymentToDeletedFriendByID(t *testing.T) {
	t.Parallel()

	deleted := testSam()
	deleted.Name = "Deleted user"
	deleted.DeletedAt = time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	m := newMocks(t)
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{}}, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{deleted}}, nil)
	m.payments.EXPECT().CreatePayment(mock.Anything, expenseservice.CreatePaymentInput{
		Actor:    testActor(),
		ViaAgent: true,
		Payment: domainexpense.PaymentInput{
			FromPersonID: testActorID,
			ToPersonID:   testSamID,
			Currency:     money.Currency("USD"),
			AmountMinor:  3000,
			Date:         time.Date(2026, 11, 21, 0, 0, 0, 0, time.UTC),
		},
	}).Return(domainexpense.Expense{
		ID:          testExpenseID,
		Kind:        domainexpense.KindPayment,
		Description: domainexpense.PaymentDescription,
		Category:    "payment",
		Currency:    "USD",
		TotalMinor:  3000,
		SplitMethod: "exact",
		Date:        time.Date(2026, 11, 21, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: testActor(), PaidMinor: 3000}},
		Shares:      []domainexpense.Share{{Person: deleted, OwedMinor: 3000}},
		CreatedBy:   testActor(),
		UpdatedBy:   testActor(),
	}, nil)

	result, _, err := m.toolset().recordPayment(m.ctx(), m.call(t), recordPaymentArgs{
		To:     testSamID.String(),
		Amount: "30.00",
		Date:   "2026-11-21",
	})
	require.NoError(t, err)
	require.Equal(t, "Recorded payment: you paid Deleted user 30.00 USD.", textOf(t, result))
}
