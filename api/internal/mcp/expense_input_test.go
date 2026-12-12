package mcp

import (
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"

	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
)

func TestBuildNewExpenseDefaults(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "84.20",
		Group:       "Lisbon trip",
	})
	require.NoError(t, err)

	now := time.Now().UTC()
	want := domainInput{
		GroupID:      testGroupID.String(),
		Currency:     "EUR",
		Total:        8420,
		Date:         time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC),
		Method:       domainsplit.MethodEqual,
		Payers:       []string{"me=84.20"},
		Participants: []string{"me", "Sam Chen", "Grandma"},
	}
	if diff := cmp.Diff(want, describeInput(input)); diff != "" {
		t.Errorf("defaults mismatch (-want +got):\n%s", diff)
	}

	validated, err := input.Validated()
	require.NoError(t, err)
	if diff := cmp.Diff("dining", string(validated.Category)); diff != "" {
		t.Errorf("guessed category mismatch (-want +got):\n%s", diff)
	}
}

func TestBuildNewExpenseGroupDefaultsExcludeDeletedMember(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	deleted := testGrandma()
	deleted.DeletedAt = time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	group := testGroup()
	group.Members = []domaingroup.Member{
		{User: testActor()},
		{User: testSam()},
		{User: deleted},
	}
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{group}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "30.00",
		Group:       "Lisbon trip",
	})
	require.NoError(t, err)
	require.Equal(t, domainsplit.MethodEqual, input.Split.Method)

	ids := make([]uuid.UUID, 0, len(input.Split.Participants))
	for _, participant := range input.Split.Participants {
		ids = append(ids, participant.PersonID)
	}
	require.Equal(t, []uuid.UUID{testActorID, testSamID}, ids)
}

func TestBuildNewExpenseGroupMethodDefaultsExcludeDeletedMember(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	deleted := testGrandma()
	deleted.DeletedAt = time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	group := testGroup()
	group.Members = []domaingroup.Member{
		{User: testActor()},
		{User: testSam()},
		{User: deleted},
	}
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{group}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "30.00",
		Group:       "Lisbon trip",
		Method:      "equal",
	})
	require.NoError(t, err)
	require.Equal(t, domainsplit.MethodEqual, input.Split.Method)

	ids := make([]uuid.UUID, 0, len(input.Split.Participants))
	for _, participant := range input.Split.Participants {
		ids = append(ids, participant.PersonID)
	}
	require.Equal(t, []uuid.UUID{testActorID, testSamID}, ids)
}

func TestBuildNewExpenseGroupDefaultsUseDefaultWeights(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	two := int32(2)
	one := int32(1)
	group := testGroup()
	group.Members = []domaingroup.Member{
		{User: testActor(), DefaultWeight: &two},
		{User: testSam(), DefaultWeight: &one},
	}
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{group}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "90.00",
		Group:       "Lisbon trip",
	})
	require.NoError(t, err)
	require.Equal(t, domainsplit.MethodShares, input.Split.Method)

	values := map[string]string{}
	for _, participant := range input.Split.Participants {
		values[describePersonID(participant.PersonID)] = participant.Value
	}
	require.Equal(t, map[string]string{"me": "2", "Sam Chen": "1"}, values)

	shares, err := input.ComputedShares()
	require.NoError(t, err)
	owed := map[string]int64{}
	for _, share := range shares {
		owed[describePersonID(share.Person.ID)] = share.OwedMinor
	}
	require.Equal(t, map[string]int64{"me": 6000, "Sam Chen": 3000}, owed)
}

func TestBuildNewExpenseItemDefaultsExcludeDeletedMember(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	deleted := testGrandma()
	deleted.DeletedAt = time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC)
	group := testGroup()
	group.Members = []domaingroup.Member{
		{User: testActor()},
		{User: testSam()},
		{User: deleted},
	}
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{group}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "10.00",
		Group:       "Lisbon trip",
		Method:      "itemized",
		Items:       []ItemArg{{Name: "Pasta", Amount: "10.00"}},
	})
	require.NoError(t, err)
	require.Len(t, input.Split.Items, 1)
	require.Equal(t, []uuid.UUID{testActorID, testSamID}, input.Split.Items[0].PersonIDs)
}

func TestBuildNewExpenseGroupSharesWithoutParticipantsUsesGroupWeights(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	two := int32(2)
	one := int32(1)
	group := testGroup()
	group.Members = []domaingroup.Member{
		{User: testActor(), DefaultWeight: &two},
		{User: testSam(), DefaultWeight: &one},
	}
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{group}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "90.00",
		Group:       "Lisbon trip",
		Method:      "shares",
	})
	require.NoError(t, err)
	require.Equal(t, domainsplit.MethodShares, input.Split.Method)

	values := map[string]string{}
	for _, participant := range input.Split.Participants {
		values[describePersonID(participant.PersonID)] = participant.Value
	}
	require.Equal(t, map[string]string{"me": "2", "Sam Chen": "1"}, values)

	shares, err := input.ComputedShares()
	require.NoError(t, err)
	owed := map[string]int64{}
	for _, share := range shares {
		owed[describePersonID(share.Person.ID)] = share.OwedMinor
	}
	require.Equal(t, map[string]int64{"me": 6000, "Sam Chen": 3000}, owed)
}

func TestBuildNewExpenseGroupSharesWithoutParticipantsWeightOneEach(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.groups.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: testActorID, IncludeArchived: true}).
		Return(groupservice.ListGroupsOutput{Groups: []domaingroup.Group{testGroup()}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "30.00",
		Group:       "Lisbon trip",
		Method:      "shares",
	})
	require.NoError(t, err)
	require.Equal(t, domainsplit.MethodShares, input.Split.Method)

	values := map[string]string{}
	for _, participant := range input.Split.Participants {
		values[describePersonID(participant.PersonID)] = participant.Value
	}
	require.Equal(t, map[string]string{"me": "1", "Sam Chen": "1", "Grandma": "1"}, values)
}

func TestBuildNewExpenseDirectDefaultsAndExplicitPayer(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, mock.Anything).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam(), testJo()}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Taxi",
		Amount:      "30",
		Currency:    "usd",
		Date:        "2026-11-20",
		Payers:      []PayerArg{{Person: "Sam Chen", Amount: "30.00"}},
	})
	require.NoError(t, err)

	want := domainInput{
		Currency:     "USD",
		Total:        3000,
		Date:         time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC),
		Method:       domainsplit.MethodEqual,
		Payers:       []string{"Sam Chen=30.00"},
		Participants: []string{"me", "Sam Chen"},
	}
	if diff := cmp.Diff(want, describeInput(input)); diff != "" {
		t.Errorf("direct expense defaults mismatch (-want +got):\n%s", diff)
	}
}

func TestBuildNewExpensePercentValuesPassThrough(t *testing.T) {
	t.Parallel()

	m := newMocks(t)
	m.people.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: testActorID}).
		Return(peopleservice.ListFriendsOutput{Friends: []domainuser.User{}}, nil).Maybe()
	m.people.EXPECT().ListKnownPeople(mock.Anything, mock.Anything).
		Return(peopleservice.ListKnownPeopleOutput{People: []domainuser.User{testSam()}}, nil)

	input, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Rent",
		Amount:      "1200.00",
		Date:        "2026-11-01",
		Method:      "percent",
		Participants: []ParticipantArg{
			{Person: "me", Value: "60"},
			{Person: "Sam Chen", Value: "40"},
		},
	})
	require.NoError(t, err)

	values := map[string]string{}
	for _, participant := range input.Split.Participants {
		values[describePersonID(participant.PersonID)] = participant.Value
	}
	if diff := cmp.Diff(map[string]string{"me": "60", "Sam Chen": "40"}, values); diff != "" {
		t.Errorf("percent values mismatch (-want +got):\n%s", diff)
	}

	shares, err := input.ComputedShares()
	require.NoError(t, err)
	for _, share := range shares {
		if share.Person.ID == testActorID {
			require.Equal(t, int64(72000), share.OwedMinor)
		}
	}
}

func TestBuildNewExpenseRejectsBadDate(t *testing.T) {
	t.Parallel()

	m := newMocks(t)

	_, err := m.toolset().buildNewExpense(m.ctx(), m.call(t), addExpenseArgs{
		Description: "Dinner",
		Amount:      "10.00",
		Date:        "20-11-2026",
	})
	require.EqualError(t, err, "date \"20-11-2026\" must be a date in YYYY-MM-DD")
}

type domainInput struct {
	GroupID      string
	Currency     string
	Total        int64
	Date         time.Time
	Method       domainsplit.Method
	Payers       []string
	Participants []string
}

func describeInput(input domainexpense.Input) domainInput {
	described := domainInput{
		Currency:     input.Currency.String(),
		Total:        input.TotalMinor,
		Date:         input.Date,
		Method:       input.Split.Method,
		Payers:       make([]string, 0, len(input.Payers)),
		Participants: make([]string, 0, len(input.Split.Participants)),
	}
	if input.GroupID != uuid.Nil {
		described.GroupID = input.GroupID.String()
	}
	for _, payer := range input.Payers {
		described.Payers = append(described.Payers, describePersonID(payer.Person.ID)+"="+money.FormatDecimal(payer.PaidMinor, input.Currency))
	}
	for _, participant := range input.Split.Participants {
		described.Participants = append(described.Participants, describePersonID(participant.PersonID))
	}

	return described
}

func describePersonID(id uuid.UUID) string {
	switch id {
	case testActorID:
		return "me"
	case testSamID:
		return "Sam Chen"
	case testJoID:
		return "Jo Park"
	case testGrandmaID:
		return "Grandma"
	default:
		return id.String()
	}
}
