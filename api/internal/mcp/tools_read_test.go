package mcp

import (
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
	balanceservice "github.com/pl3lee/chipin/api/internal/service/balance"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
)

func testGroup() domaingroup.Group {
	return domaingroup.Group{
		ID:              testGroupID,
		Name:            "Lisbon trip",
		Kind:            domaingroup.KindTrip,
		DefaultCurrency: "EUR",
		SimplifyDebts:   true,
		CreatedAt:       time.Date(2026, 11, 1, 9, 0, 0, 0, time.UTC),
		Members: []domaingroup.Member{
			{User: testActor()},
			{User: testSam()},
			{User: testGrandma()},
		},
	}
}

func testExpense() domainexpense.Expense {
	return domainexpense.Expense{
		ID:          testExpenseID,
		Kind:        domainexpense.KindExpense,
		GroupID:     testGroupID,
		GroupName:   "Lisbon trip",
		Description: "Dinner",
		Category:    "dining",
		Currency:    "EUR",
		TotalMinor:  8420,
		SplitMethod: "equal",
		Date:        time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC),
		Payers:      []domainexpense.Payer{{Person: testActor(), PaidMinor: 8420}},
		Shares: []domainexpense.Share{
			{Person: testActor(), OwedMinor: 2806},
			{Person: testSam(), OwedMinor: 2807},
			{Person: testGrandma(), OwedMinor: 2807},
		},
		MyEffectMinor: 5614,
		CreatedBy:     testActor(),
		UpdatedBy:     testActor(),
		CreatedAt:     time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC),
		UpdatedAt:     time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC),
	}
}

func TestWhoAmI(t *testing.T) {
	t.Parallel()

	m := newMocks(t)

	result, out, err := m.toolset().whoami(m.ctx(), m.call(t), whoAmIArgs{})
	require.NoError(t, err)
	if diff := cmp.Diff("You are Alex Rivera <alex@example.com>, default currency USD.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	want := WhoAmIResult{
		Person:          PersonView{ID: testActorID.String(), Name: "Alex Rivera", Email: emailPtr("alex@example.com")},
		DefaultCurrency: "USD",
	}
	if diff := cmp.Diff(want, out); diff != "" {
		t.Errorf("whoami mismatch (-want +got):\n%s", diff)
	}
}

func TestNewCallRequiresPrincipal(t *testing.T) {
	t.Parallel()

	_, err := newMocks(t).toolset().newCall(t.Context())
	require.ErrorIs(t, err, errNoPrincipal)

	principal, err := principalFromContext(WithPrincipal(t.Context(), Principal{User: testSam(), Scopes: domainoauth.NewScopeSet(domainoauth.ScopeRead)}))
	require.NoError(t, err)
	if diff := cmp.Diff(Principal{User: testSam(), Scopes: domainoauth.NewScopeSet(domainoauth.ScopeRead)}, principal); diff != "" {
		t.Errorf("principal mismatch (-want +got):\n%s", diff)
	}
}

func TestListGroups(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)

	result, out, err := m.toolset().listGroups(m.ctx(), m.call(t), listGroupsArgs{})
	require.NoError(t, err)
	if diff := cmp.Diff("1 group: Lisbon trip (trip, EUR, 3 members).", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]GroupView{newGroupView(testGroup())}, out.Groups); diff != "" {
		t.Errorf("groups mismatch (-want +got):\n%s", diff)
	}
}

func TestGetGroup(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)

	result, out, err := m.toolset().getGroup(m.ctx(), m.call(t), getGroupArgs{Group: "lisbon trip"})
	require.NoError(t, err)
	if diff := cmp.Diff("Lisbon trip (trip, EUR, 3 members): you, Sam Chen and Grandma.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(newGroupView(testGroup()), out.Group); diff != "" {
		t.Errorf("group mismatch (-want +got):\n%s", diff)
	}
}

func TestListFriends(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{testSam(), testGrandma()}}, nil)

	result, out, err := m.toolset().listFriends(m.ctx(), m.call(t), listFriendsArgs{})
	require.NoError(t, err)
	if diff := cmp.Diff("2 friends: Sam Chen and Grandma.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	want := []PersonView{
		newPersonView(testSam()),
		newPersonView(testGrandma()),
	}
	if diff := cmp.Diff(want, out.Friends); diff != "" {
		t.Errorf("friends mismatch (-want +got):\n%s", diff)
	}
}

func TestGetBalances(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.balances.EXPECT().GetBalances(mock.Anything, balanceservice.BalancesInput{Me: testActorID, DefaultCurrency: money.Currency("USD")}).
		Return(balanceservice.BalancesOutput{
			Totals: []balanceservice.CurrencyTotal{{Currency: "USD", OwedToMeMinor: 4210, IOweMinor: 0, NetMinor: 4210}},
			Converted: &balanceservice.ConvertedTotal{
				Currency: "USD", OwedToMeMinor: 4210, IOweMinor: 0, NetMinor: 4210, RatesDate: "2026-11-19",
			},
			Friends: []balanceservice.PersonBalances{
				{Person: testSam(), Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}}},
			},
			Groups: []balanceservice.GroupPosition{
				{GroupID: testGroupID, Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}}},
			},
		}, nil)

	result, out, err := m.toolset().getBalances(m.ctx(), m.call(t), getBalancesArgs{})
	require.NoError(t, err)
	wantSentence := "In USD you are owed 42.10 and you owe 0.00 (net 42.10). That is 42.10 USD at rates from 2026-11-19. Friends: Sam Chen (+42.10 USD)."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]CurrencyTotalView{{Currency: "USD", OwedToMe: "42.10", IOwe: "0.00", Net: "42.10"}}, out.Balances.Totals); diff != "" {
		t.Errorf("totals mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]FriendBalanceView{{Person: newPersonView(testSam()), Balances: []MoneyView{{Currency: "USD", Amount: "42.10"}}}}, out.Balances.Friends); diff != "" {
		t.Errorf("friends mismatch (-want +got):\n%s", diff)
	}
}

func TestExplainBalance(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	m.balances.EXPECT().GetFriendBalance(mock.Anything, balanceservice.FriendBalanceInput{Me: testActorID, Other: testSamID, DefaultCurrency: "USD"}).
		Return(balanceservice.FriendBalanceOutput{
			Person:   testSam(),
			Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}},
			Groups: []balanceservice.GroupBalanceLine{
				{GroupID: testGroupID, GroupName: "Lisbon trip", Balances: []money.Money{{Currency: "USD", AmountMinor: 4210}}},
			},
			Direct: []money.Money{{Currency: "USD", AmountMinor: 0}},
		}, nil)

	result, out, err := m.toolset().explainBalance(m.ctx(), m.call(t), explainBalanceArgs{Person: "Sam Chen"})
	require.NoError(t, err)
	wantSentence := "With Sam Chen: net (+42.10 USD). Groups: Lisbon trip (+42.10 USD). Direct: (+0.00 USD)."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("Sam Chen", out.Balance.Person.Name); diff != "" {
		t.Errorf("person mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]GroupBalanceLineView{{GroupID: testGroupID.String(), GroupName: "Lisbon trip", Balances: []MoneyView{{Currency: "USD", Amount: "42.10"}}}}, out.Balance.Groups); diff != "" {
		t.Errorf("groups mismatch (-want +got):\n%s", diff)
	}
}

func TestGetGroupBalances(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.balances.EXPECT().GetGroupBalances(mock.Anything, balanceservice.GroupBalancesInput{GroupID: testGroupID, ViewerID: testActorID, DefaultCurrency: "USD"}).
		Return(balanceservice.GroupBalancesOutput{
			Simplified: true,
			Members: []balanceservice.MemberBalances{
				{Person: testActor(), Balances: []money.Money{{Currency: "EUR", AmountMinor: 5614}}},
				{Person: testSam(), Balances: []money.Money{{Currency: "EUR", AmountMinor: -2807}}},
			},
			Debts: []balanceservice.Debt{{From: testSam(), To: testActor(), Currency: "EUR", AmountMinor: 2807}},
		}, nil)

	result, out, err := m.toolset().getGroupBalances(m.ctx(), m.call(t), getGroupBalancesArgs{Group: "Lisbon trip"})
	require.NoError(t, err)
	wantSentence := "Lisbon trip: Alex Rivera (+56.14 EUR), Sam Chen (-28.07 EUR). Sam Chen owes Alex Rivera 28.07 EUR."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(testGroupID.String(), out.Balances.GroupID); diff != "" {
		t.Errorf("group id mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]DebtView{{From: newPersonView(testSam()), To: newPersonView(testActor()), Currency: "EUR", Amount: "28.07"}}, out.Balances.Debts); diff != "" {
		t.Errorf("debts mismatch (-want +got):\n%s", diff)
	}
}

func TestSettleUpSuggestions(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, peopleservice.ListKnownPeopleInput{UserID: testActorID}).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)
	groupID := testGroupID
	m.balances.EXPECT().GetSettleUp(mock.Anything, balanceservice.SettleUpInput{Me: testActorID, GroupID: testGroupID, PersonID: testSamID}).
		Return(balanceservice.SettleUpOutput{Suggestions: []balanceservice.Suggestion{
			{From: testActor(), To: testSam(), Currency: "EUR", AmountMinor: 3000, GroupID: &groupID},
		}}, nil)

	result, out, err := m.toolset().settleUpSuggestions(m.ctx(), m.call(t), settleUpSuggestionsArgs{Group: "Lisbon trip", Person: "Sam Chen"})
	require.NoError(t, err)
	if diff := cmp.Diff("1 payment: Alex Rivera pays Sam Chen 30.00 EUR.", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(1, len(out.Suggestions)); diff != "" {
		t.Errorf("suggestions mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(testGroupID.String(), *out.Suggestions[0].GroupID); diff != "" {
		t.Errorf("group id mismatch (-want +got):\n%s", diff)
	}
}

func TestListExpenses(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)
	next := domainexpense.Cursor{Date: time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC), CreatedAt: time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC), ID: testExpenseID}
	m.expenses.EXPECT().ListExpenses(mock.Anything, expenseservice.ListExpensesInput{
		Actor: testActor(),
		Query: domainexpense.ListQuery{
			GroupID: testGroupID,
			Search:  "dinner",
			Limit:   10,
		},
	}).Return(domainexpense.Page{Expenses: []domainexpense.Expense{testExpense()}, NextCursor: &next}, nil)

	result, out, err := m.toolset().listExpenses(m.ctx(), m.call(t), listExpensesArgs{Group: "Lisbon trip", Query: "dinner", Limit: 10})
	require.NoError(t, err)
	if diff := cmp.Diff("1+ expense: \"Dinner\" 84.20 EUR (2026-11-20).", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	require.NotNil(t, out.NextCursor)
	if diff := cmp.Diff(testExpenseID.String(), out.Expenses[0].ID); diff != "" {
		t.Errorf("expense id mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("84.20", out.Expenses[0].Total); diff != "" {
		t.Errorf("total mismatch (-want +got):\n%s", diff)
	}
}

func TestListExpensesRejectsInvalidLimit(t *testing.T) {
	t.Parallel()

	m := newMocks(t)

	_, _, err := m.toolset().listExpenses(m.ctx(), m.call(t), listExpensesArgs{Limit: 500})
	require.EqualError(t, err, "limit must be between 1 and 100")
}

func TestGetExpense(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().GetExpense(mock.Anything, expenseservice.GetExpenseInput{Actor: testActor(), ExpenseID: testExpenseID}).
		Return(testExpense(), nil)
	m.expenses.EXPECT().ListComments(mock.Anything, expenseservice.ListCommentsInput{Actor: testActor(), ExpenseID: testExpenseID}).
		Return([]domainexpense.Comment{{
			ID:        testJoID,
			Author:    testSam(),
			Body:      "I paid the taxi.",
			CreatedAt: time.Date(2026, 11, 21, 8, 0, 0, 0, time.UTC),
		}}, nil)

	result, out, err := m.toolset().getExpense(m.ctx(), m.call(t), getExpenseArgs{ExpenseID: testExpenseID.String()})
	require.NoError(t, err)
	wantSentence := "\"Dinner\" 84.20 EUR in Lisbon trip on 2026-11-20 (dining): you paid; shares: you 28.06, Sam Chen 28.07, Grandma 28.07. 1 comment."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(1, len(out.Comments)); diff != "" {
		t.Errorf("comments mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("56.14", out.Expense.MyEffect); diff != "" {
		t.Errorf("my effect mismatch (-want +got):\n%s", diff)
	}
}

func TestListActivity(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.activity.EXPECT().List(mock.Anything, activityservice.ListInput{UserID: testActorID, Limit: 5}).
		Return(activityservice.ListOutput{Page: domainactivity.FeedPage{Items: []domainactivity.FeedItem{{
			ID:        testJoID,
			Kind:      domainactivity.KindExpenseCreated,
			Actor:     testActor(),
			ViaAgent:  true,
			GroupID:   testGroupID,
			GroupName: "Lisbon trip",
			ExpenseID: testExpenseID,
			Payload:   domainactivity.Payload{ExpenseDescription: "Dinner", Currency: "EUR"},
			CreatedAt: time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC),
		}}}}, nil)

	result, out, err := m.toolset().listActivity(m.ctx(), m.call(t), listActivityArgs{Limit: 5})
	require.NoError(t, err)
	wantSentence := "1 activity: expense_created by Alex Rivera \"Dinner\" in Lisbon trip."
	if diff := cmp.Diff(wantSentence, textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff("expense_created", out.Activities[0].Kind); diff != "" {
		t.Errorf("kind mismatch (-want +got):\n%s", diff)
	}
	if !out.Activities[0].ViaAgent {
		t.Error("expected via_agent to be reported")
	}
}

func TestActivityPhrase(t *testing.T) {
	t.Parallel()

	alex := PersonView{ID: testActorID.String(), Name: "Alex Rivera"}
	grandma := PersonView{ID: "019d37b7-0002-7aaa-8aaa-0000000000a1", Name: "Grandma", IsPlaceholder: true}

	tests := []struct {
		name string
		item ActivityView
		want string
	}{
		{
			name: "an expense names its description",
			item: ActivityView{
				Kind:      "expense_created",
				Actor:     &alex,
				Payload:   ActivityPayloadView{ExpenseDescription: "Dinner", Total: "48.00", Currency: "EUR"},
				GroupName: "Lisbon trip",
			},
			want: "expense_created by Alex Rivera \"Dinner\" 48.00 EUR in Lisbon trip",
		},
		{
			name: "a claim names the line and the person who has it",
			item: ActivityView{
				Kind:      "item_claimed",
				Actor:     &alex,
				Payload:   ActivityPayloadView{ItemName: "Pasta", Total: "24.00", Currency: "EUR", SubjectPerson: &grandma},
				GroupName: "Lisbon trip",
			},
			want: "item_claimed by Alex Rivera \"Pasta\" 24.00 EUR for Grandma in Lisbon trip",
		},
		{
			name: "a claim for the actor repeats no name",
			item: ActivityView{
				Kind:      "item_claimed",
				Actor:     &alex,
				Payload:   ActivityPayloadView{ItemName: "Pasta", Total: "24.00", Currency: "EUR", SubjectPerson: &alex},
				GroupName: "Lisbon trip",
			},
			want: "item_claimed by Alex Rivera \"Pasta\" 24.00 EUR in Lisbon trip",
		},
		{
			name: "an unclaim names the line and the person who lost it",
			item: ActivityView{
				Kind:      "item_unclaimed",
				Actor:     &alex,
				Payload:   ActivityPayloadView{ItemName: "Wine", Total: "12.00", Currency: "EUR", SubjectPerson: &grandma},
				GroupName: "Lisbon trip",
			},
			want: "item_unclaimed by Alex Rivera \"Wine\" 12.00 EUR for Grandma in Lisbon trip",
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(test.want, activityPhrase(test.item)); diff != "" {
				t.Errorf("phrase mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestListCategories(t *testing.T) {
	t.Parallel()

	m := newMocks(t)

	result, out, err := m.toolset().listCategories(m.ctx(), m.call(t), listCategoriesArgs{})
	require.NoError(t, err)
	require.NotEmpty(t, out.Categories)
	require.Contains(t, textOf(t, result), "categories:")
	if diff := cmp.Diff("dining", out.Categories[0].ID); diff != "" {
		t.Errorf("first category mismatch (-want +got):\n%s", diff)
	}
}

func TestAddComment(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.expenses.EXPECT().AddComment(mock.Anything, expenseservice.AddCommentInput{
		Actor:     testActor(),
		ViaAgent:  true,
		ExpenseID: testExpenseID,
		Body:      "Looks right.",
	}).Return(domainexpense.Comment{ID: testJoID, Author: testActor(), Body: "Looks right.", CreatedAt: time.Now().UTC()}, nil)
	m.expenses.EXPECT().GetExpense(mock.Anything, expenseservice.GetExpenseInput{Actor: testActor(), ExpenseID: testExpenseID}).
		Return(testExpense(), nil)

	result, out, err := m.toolset().addComment(m.ctx(), m.call(t), addCommentArgs{ExpenseID: testExpenseID.String(), Body: "Looks right."})
	require.NoError(t, err)
	if diff := cmp.Diff("Commented on \"Dinner\": \"Looks right.\".", textOf(t, result)); diff != "" {
		t.Errorf("sentence mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(testExpenseID.String(), out.ExpenseID); diff != "" {
		t.Errorf("expense id mismatch (-want +got):\n%s", diff)
	}
}
