//go:build integration

package blocks_test

import (
	"fmt"
	"github.com/google/go-cmp/cmp"
	"net/http"
	"testing"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	"github.com/pl3lee/chipin/api/internal/api/expensetransport"
	groupsapi "github.com/pl3lee/chipin/api/internal/api/groups"
	"github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/stretchr/testify/require"
)

type enforcementActors struct {
	server   *apitest.Server
	a        *apitest.Client
	b        *apitest.Client
	aID      uuid.UUID
	bID      uuid.UUID
	blockerA bool
}

func TestBlockedWriteEnforcement(t *testing.T) {
	for _, direction := range []struct {
		name     string
		blockerA bool
	}{
		{name: "a_blocked_b", blockerA: true},
		{name: "b_blocked_a", blockerA: false},
	} {
		t.Run(direction.name, func(t *testing.T) {
			cases := []struct {
				name string
				run  func(*testing.T, *enforcementActors)
			}{
				{name: "create_group_with_member", run: testCreateGroupWithBlockedMember},
				{name: "add_member", run: testAddBlockedMember},
				{name: "accept_invite", run: testAcceptBlockedInvite},
				{name: "add_friend", run: testAddBlockedFriend},
				{name: "create_direct_expense", run: testCreateBlockedDirectExpense},
				{name: "edit_direct_expense_to_add_blocked_person", run: testEditDirectExpenseToAddBlockedPerson},
				{name: "payment_allowed", run: testBlockedPaymentAllowed},
				{name: "edit_expense_with_existing_pair_allowed", run: testExistingPairEditAllowed},
				{name: "shared_group_expense_allowed", run: testSharedGroupExpenseAllowed},
			}
			for _, tc := range cases {
				t.Run(tc.name, func(t *testing.T) {
					a := newEnforcementActors(t, direction.blockerA, tc.name != "edit_expense_with_existing_pair_allowed")
					tc.run(t, a)
				})
			}
		})
	}
}

func newEnforcementActors(t *testing.T, blockerA, insertBlock bool) *enforcementActors {
	t.Helper()
	server := apitest.NewServer(t)
	a := server.NewAuthenticatedClient(t, uuid.NewString()+"@example.test", "Person A")
	b := server.NewAuthenticatedClient(t, uuid.NewString()+"@example.test", "Person B")
	actors := &enforcementActors{server: server, a: a, b: b, aID: uuid.MustParse(a.UserID), bID: uuid.MustParse(b.UserID), blockerA: blockerA}
	if insertBlock {
		actors.addBlock(t, blockerA)
	}
	return actors
}

func (a *enforcementActors) addBlock(t *testing.T, blockerA bool) {
	t.Helper()
	blocker, blocked := a.aID, a.bID
	if !blockerA {
		blocker, blocked = a.bID, a.aID
	}
	_, err := a.server.Pool().Exec(t.Context(), `INSERT INTO blocks(blocker_id,blocked_id) VALUES($1,$2)`, blocker, blocked)
	require.NoError(t, err)
}

func createEnforcementGroup(t *testing.T, client *apitest.Client, members ...string) groupsapi.GroupBody {
	t.Helper()
	request := groupsapi.CreateGroupRequestBody{Name: "Enforcement fixture", Kind: "other", DefaultCurrency: "USD"}
	for _, id := range members {
		personID := id
		request.Members = append(request.Members, groupsapi.MemberRequestBody{PersonID: &personID})
	}
	var group groupsapi.GroupBody
	response := client.RequestJSON(t, http.MethodPost, "/v1/groups", request, &group)
	require.Equal(t, http.StatusOK, response.StatusCode)
	return group
}

func createDirectExpense(t *testing.T, client *apitest.Client, participantID string) expensetransport.Expense {
	t.Helper()
	var created expensetransport.Expense
	response := client.RequestJSON(t, http.MethodPost, "/v1/expenses", expenseInput(nil, client.UserID, participantID), &created)
	require.Equal(t, http.StatusCreated, response.StatusCode)
	return created
}

func expenseInput(groupID *string, payerID string, participants ...string) expensetransport.Input {
	input := expensetransport.Input{
		GroupID: groupID, Description: "Shared expense", Currency: "USD", TotalMinor: 1000, Date: "2026-12-15",
		Payers: []expensetransport.PayerInput{{PersonID: payerID, PaidMinor: 1000}},
		Split:  expensetransport.SplitInput{Method: "equal"},
	}
	for _, id := range participants {
		input.Split.Participants = append(input.Split.Participants, expensetransport.ParticipantInput{PersonID: id})
	}
	return input
}

func assertPersonBlocked(t *testing.T, response *http.Response, problem shared.ErrorModel) {
	t.Helper()
	require.Equal(t, http.StatusConflict, response.StatusCode)
	require.Empty(t, cmp.Diff(shared.ErrorModel{Title: "Conflict", Status: http.StatusConflict, Detail: "You can't add this person.", Key: shared.ErrorKeyPersonBlocked}, problem))
}

func testCreateGroupWithBlockedMember(t *testing.T, a *enforcementActors) {
	var problem shared.ErrorModel
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/groups", groupsapi.CreateGroupRequestBody{
		Name: "Blocked group", Kind: "other", DefaultCurrency: "USD",
		Members: []groupsapi.MemberRequestBody{{PersonID: stringPointer(a.bID.String())}},
	}, &problem)
	assertPersonBlocked(t, response, problem)
}

func testAddBlockedMember(t *testing.T, a *enforcementActors) {
	group := createEnforcementGroup(t, a.a)
	var problem shared.ErrorModel
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/groups/"+group.ID+"/members", groupsapi.MemberRequestBody{PersonID: stringPointer(a.bID.String())}, &problem)
	assertPersonBlocked(t, response, problem)
}

func testAcceptBlockedInvite(t *testing.T, a *enforcementActors) {
	groupID := uuid.New()
	token := uuid.NewString()
	_, err := a.server.Pool().Exec(t.Context(), `INSERT INTO groups(id,name,kind,default_currency,invite_token,created_by_user_id) VALUES($1,'Invite fixture','other','USD',$2,$3)`, groupID, token, a.bID)
	require.NoError(t, err)
	_, err = a.server.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2)`, groupID, a.bID)
	require.NoError(t, err)
	var problem shared.ErrorModel
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/invites/"+token+"/accept", map[string]any{}, &problem)
	assertPersonBlocked(t, response, problem)
}

func TestExistingMemberCanReacceptInviteWhileBlocked(t *testing.T) {
	a := newEnforcementActors(t, true, true)
	groupID := uuid.New()
	token := uuid.NewString()
	_, err := a.server.Pool().Exec(t.Context(), `INSERT INTO groups(id,name,kind,default_currency,invite_token,created_by_user_id) VALUES($1,'Existing member','other','USD',$2,$3)`, groupID, token, a.bID)
	require.NoError(t, err)
	_, err = a.server.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2),($1,$3)`, groupID, a.aID, a.bID)
	require.NoError(t, err)
	var got groupsapi.GroupBody
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/invites/"+token+"/accept", map[string]any{}, &got)
	require.Equal(t, http.StatusOK, response.StatusCode)
	var expected groupsapi.GroupBody
	response = a.a.RequestJSON(t, http.MethodGet, "/v1/groups/"+groupID.String(), nil, &expected)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Empty(t, cmp.Diff(expected, got))
}

func TestDeletedBlockedMemberDoesNotRefuseInviteJoin(t *testing.T) {
	a := newEnforcementActors(t, true, true)
	groupID := uuid.New()
	token := uuid.NewString()
	_, err := a.server.Pool().Exec(t.Context(), `INSERT INTO groups(id,name,kind,default_currency,invite_token,created_by_user_id) VALUES($1,'Deleted member','other','USD',$2,$3)`, groupID, token, a.bID)
	require.NoError(t, err)
	_, err = a.server.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2)`, groupID, a.bID)
	require.NoError(t, err)
	_, err = a.server.Pool().Exec(t.Context(), `UPDATE users SET deleted_at=NOW() WHERE id=$1`, a.bID)
	require.NoError(t, err)
	var got groupsapi.GroupBody
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/invites/"+token+"/accept", map[string]any{}, &got)
	require.Equal(t, http.StatusOK, response.StatusCode)
	var expected groupsapi.GroupBody
	response = a.a.RequestJSON(t, http.MethodGet, "/v1/groups/"+groupID.String(), nil, &expected)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Empty(t, cmp.Diff(expected, got))
}

func testAddBlockedFriend(t *testing.T, a *enforcementActors) {
	var problem shared.ErrorModel
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/friends", map[string]string{"name": "Person B", "email": a.b.Email}, &problem)
	assertPersonBlocked(t, response, problem)
}

func testCreateBlockedDirectExpense(t *testing.T, a *enforcementActors) {
	var problem shared.ErrorModel
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/expenses", expenseInput(nil, a.a.UserID, a.a.UserID, a.b.UserID), &problem)
	assertPersonBlocked(t, response, problem)
}

func testEditDirectExpenseToAddBlockedPerson(t *testing.T, a *enforcementActors) {
	created := createDirectExpense(t, a.a, a.a.UserID)
	var problem shared.ErrorModel
	response := a.a.RequestJSON(t, http.MethodPut, "/v1/expenses/"+created.ID, expenseInput(nil, a.a.UserID, a.a.UserID, a.b.UserID), &problem)
	assertPersonBlocked(t, response, problem)
}

func testBlockedPaymentAllowed(t *testing.T, a *enforcementActors) {
	var payment expensetransport.Expense
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/payments", map[string]any{
		"from_person_id": a.a.UserID, "to_person_id": a.b.UserID, "currency": "USD", "amount_minor": 100, "date": "2026-12-15",
	}, &payment)
	require.Equal(t, http.StatusCreated, response.StatusCode, responseBody(t, response))
	require.Equal(t, "payment", payment.Kind)
}

func testExistingPairEditAllowed(t *testing.T, a *enforcementActors) {
	created := createDirectExpense(t, a.a, a.b.UserID)
	a.addBlock(t, a.blockerA)
	var updated expensetransport.Expense
	response := a.a.RequestJSON(t, http.MethodPut, "/v1/expenses/"+created.ID, expenseInput(nil, a.a.UserID, a.a.UserID, a.b.UserID), &updated)
	require.Equal(t, http.StatusOK, response.StatusCode, responseBody(t, response))
	require.Equal(t, created.ID, updated.ID)
}

func testSharedGroupExpenseAllowed(t *testing.T, a *enforcementActors) {
	groupID := uuid.New()
	_, err := a.server.Pool().Exec(t.Context(), `INSERT INTO groups(id,name,kind,default_currency,invite_token,created_by_user_id) VALUES($1,'Shared fixture','other','USD',$2,$3)`, groupID, uuid.NewString(), a.aID)
	require.NoError(t, err)
	_, err = a.server.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2),($1,$3)`, groupID, a.aID, a.bID)
	require.NoError(t, err)
	groupIDString := groupID.String()
	var created expensetransport.Expense
	response := a.a.RequestJSON(t, http.MethodPost, "/v1/expenses", expenseInput(&groupIDString, a.a.UserID, a.a.UserID, a.b.UserID), &created)
	require.Equal(t, http.StatusCreated, response.StatusCode, responseBody(t, response))
	require.Equal(t, groupIDString, *created.GroupID)
}

func stringPointer(value string) *string { return &value }

func responseBody(t *testing.T, response *http.Response) string {
	t.Helper()
	return fmt.Sprintf("status %d", response.StatusCode)
}
