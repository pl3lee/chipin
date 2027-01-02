//go:build integration
// +build integration

package expenses_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"slices"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"
	activityapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/activity"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	expensesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/expenses"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	groupsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/groups"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/require"
)

func TestItemClaimsThroughTheAPI(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	alex := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	sam := server.NewAuthenticatedClient(t, "sam@example.com", "Sam Chen")

	group := createHomeGroup(t, alex, sam.UserID)
	grandmaID := memberID(t, group, "Grandma")

	created := createItemizedExpense(t, alex, group.ID, sam.UserID)
	require.Empty(t, linePeople(t, created, "Wine"))
	require.Equal(t, []int64{2710, 2710}, owedMinutes(created.Shares))

	wineID := lineID(t, created, "Wine")
	dessertID := lineID(t, created, "Dessert")

	claimsPath := "/v1/expenses/" + created.ID + "/items/" + wineID + "/claims"
	var claimed expensetransport.Expense
	resp := alex.RequestJSON(t, http.MethodPost, claimsPath, expensesapi.ClaimItemRequestBody{PersonID: sam.UserID}, &claimed)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	want := created
	want.Shares = sharesOwed(created.Shares, map[string]int64{alex.UserID: 1355, sam.UserID: 4065})
	want.Items = withLinePeople(created.Items, "Wine", []string{sam.UserID})
	want.MyEffectMinor = 4065
	// updated_at is the claim's own clock, so take it from the response.
	want.UpdatedAt = claimed.UpdatedAt
	if diff := cmp.Diff(want, claimed); diff != "" {
		t.Errorf("claimed expense mismatch (-want +got):\n%s", diff)
	}

	var repeated expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodPost, claimsPath, expensesapi.ClaimItemRequestBody{PersonID: sam.UserID}, &repeated)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	if diff := cmp.Diff(claimed, repeated); diff != "" {
		t.Errorf("a repeated claim changed the expense (-want +got):\n%s", diff)
	}

	var unclaimed expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodDelete, claimsPath+"/"+sam.UserID, nil, &unclaimed)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	restored := created
	restored.UpdatedAt = unclaimed.UpdatedAt
	if diff := cmp.Diff(restored, unclaimed); diff != "" {
		t.Errorf("unclaimed expense mismatch (-want +got):\n%s", diff)
	}

	history := fetchHistory(t, alex, created.ID)
	wantKinds := []string{"item_unclaimed", "item_claimed", "expense_created"}
	gotKinds := make([]string, 0, len(history.Activities))
	for _, entry := range history.Activities {
		gotKinds = append(gotKinds, entry.Kind)
	}
	if diff := cmp.Diff(wantKinds, gotKinds); diff != "" {
		t.Errorf("history kinds mismatch (-want +got):\n%s", diff)
	}

	alexPerson := memberPerson(t, group, "Alex Rivera")
	samPerson := memberPerson(t, group, "Sam Chen")
	wineMinor := int64(1200)
	winePayload := activityapi.ActivityPayloadBody{
		ExpenseDescription: "Dinner at Lupa",
		TotalMinor:         &wineMinor,
		Currency:           "USD",
		ItemName:           "Wine",
		SubjectPerson:      &samPerson,
	}
	for _, kind := range []string{"item_claimed", "item_unclaimed"} {
		activity := historyActivity(t, history, kind, "Wine")
		wantActivity := activityapi.ActivityBody{
			ID:             activity.ID,
			Kind:           kind,
			Actor:          &alexPerson,
			GroupID:        &group.ID,
			GroupName:      "Home",
			ExpenseID:      &created.ID,
			Payload:        winePayload,
			SubjectExpense: &activityapi.SubjectExpenseBody{Currency: "USD", TotalMinor: 5420, Kind: "expense"},
			MyEffectMinor:  2710,
			CreatedAt:      activity.CreatedAt,
			Read:           true,
		}
		if diff := cmp.Diff(wantActivity, activity); diff != "" {
			t.Errorf("%s activity mismatch (-want +got):\n%s", kind, diff)
		}
	}

	put := expensetransport.Input{
		GroupID:     &group.ID,
		Description: "Dinner at Lupa",
		Currency:    "USD",
		TotalMinor:  5420,
		Date:        "2026-11-20",
		Payers:      []expensetransport.PayerInput{{PersonID: alex.UserID, PaidMinor: 5420}},
		Split: expensetransport.SplitInput{
			Method: "itemized",
			Items: []expensetransport.ItemInput{
				{ID: lineID(t, created, "Pasta"), Name: "Pasta", AmountMinor: 2400, PersonIDs: []string{sam.UserID}},
				{ID: wineID, Name: "Wine", AmountMinor: 1200},
				{ID: dessertID, Name: "Dessert", AmountMinor: 1200},
			},
			ExtrasMinor: 620,
		},
	}
	var updated expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodPut, "/v1/expenses/"+created.ID, put, &updated)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	if diff := cmp.Diff([]string{lineID(t, created, "Pasta"), wineID, dessertID}, lineIDs(updated)); diff != "" {
		t.Errorf("line ids after PUT mismatch (-want +got):\n%s", diff)
	}

	claims := claimConcurrently(t, server.URL(), created.ID, []concurrentClaim{
		{method: http.MethodPost, token: alex.SessionToken, itemID: wineID, personID: sam.UserID},
		{method: http.MethodPost, token: alex.SessionToken, itemID: dessertID, personID: grandmaID},
	})
	require.Equal(t, []int{http.StatusOK, http.StatusOK}, claimStatuses(claims))

	var reread expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodGet, "/v1/expenses/"+created.ID, nil, &reread)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	samPerson = memberPerson(t, group, "Sam Chen")
	grandmaPerson := memberPerson(t, group, "Grandma")
	require.True(t, grandmaPerson.IsPlaceholder)
	wantReread := updated
	wantReread.Items = withLinePeople(updated.Items, "Wine", []string{sam.UserID})
	wantReread.Items = withLinePeople(wantReread.Items, "Dessert", []string{grandmaID})
	wantReread.Shares = []expensetransport.Share{
		{Person: samPerson, OwedMinor: 4065},
		{Person: grandmaPerson, OwedMinor: 1355},
	}
	wantReread.MyEffectMinor = 5420
	wantReread.NeedsItemClaimConfirmation = false
	wantReread.UpdatedAt = reread.UpdatedAt
	if diff := cmp.Diff(wantReread, reread); diff != "" {
		t.Errorf("claimed expense mismatch (-want +got):\n%s", diff)
	}

	dessertMinor := int64(1200)
	claimedHistory := fetchHistory(t, alex, created.ID)
	dessertActivity := historyActivity(t, claimedHistory, "item_claimed", "Dessert")
	wantDessert := activityapi.ActivityBody{
		ID:        dessertActivity.ID,
		Kind:      "item_claimed",
		Actor:     &alexPerson,
		GroupID:   &group.ID,
		GroupName: "Home",
		ExpenseID: &created.ID,
		Payload: activityapi.ActivityPayloadBody{
			ExpenseDescription: "Dinner at Lupa",
			TotalMinor:         &dessertMinor,
			Currency:           "USD",
			ItemName:           "Dessert",
			SubjectPerson:      &grandmaPerson,
		},
		SubjectExpense: &activityapi.SubjectExpenseBody{Currency: "USD", TotalMinor: 5420, Kind: "expense"},
		MyEffectMinor:  5420,
		CreatedAt:      dessertActivity.CreatedAt,
		Read:           true,
	}
	if diff := cmp.Diff(wantDessert, dessertActivity); diff != "" {
		t.Errorf("placeholder item_claimed activity mismatch (-want +got):\n%s", diff)
	}
}

func TestItemClaimConfirmationPrioritizesExpensesPerAccount(t *testing.T) {
	t.Parallel()
	server := apitest.NewServer(t)
	alex := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	sam := server.NewAuthenticatedClient(t, "sam@example.com", "Sam Chen")
	outsider := server.NewAuthenticatedClient(t, "outside@example.com", "Outsider")
	group := createHomeGroup(t, alex, sam.UserID)
	receipt := createItemizedExpense(t, alex, group.ID, sam.UserID)
	var newer expensetransport.Expense
	resp := alex.RequestJSON(t, http.MethodPost, "/v1/expenses", expensetransport.Input{
		GroupID: &group.ID, Description: "Newer expense", Currency: "USD", TotalMinor: 1000, Date: "2026-11-21",
		Payers: []expensetransport.PayerInput{{PersonID: alex.UserID, PaidMinor: 1000}},
		Split:  expensetransport.SplitInput{Method: "equal", Participants: []expensetransport.ParticipantInput{{PersonID: alex.UserID}}},
	}, &newer)
	require.Equal(t, http.StatusCreated, resp.StatusCode)

	listPath := "/v1/expenses?group_id=" + group.ID + "&prioritize_item_claims=true&limit=1"
	list := func(client *apitest.Client, path string) expensesapi.ListExpensesResponseBody {
		var page expensesapi.ListExpensesResponseBody
		resp := client.RequestJSON(t, http.MethodGet, path, nil, &page)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Len(t, page.Expenses, 1)
		return page
	}
	confirmPath := func(id string) string { return "/v1/expenses/" + id + "/item-claims/confirm" }
	first := list(alex, listPath)
	require.Equal(t, receipt.ID, first.Expenses[0].ID)
	require.True(t, first.Expenses[0].NeedsItemClaimConfirmation)
	require.NotNil(t, first.NextCursor)
	require.Equal(t, newer.ID, list(alex, listPath+"&cursor="+*first.NextCursor).Expenses[0].ID)

	resp = outsider.RequestJSON(t, http.MethodPost, confirmPath(receipt.ID), nil, nil)
	require.Equal(t, http.StatusNotFound, resp.StatusCode)
	resp = alex.RequestJSON(t, http.MethodPost, confirmPath(newer.ID), nil, nil)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	for range 2 {
		resp = alex.RequestJSON(t, http.MethodPost, confirmPath(receipt.ID), nil, nil)
		require.Equal(t, http.StatusNoContent, resp.StatusCode)
	}
	first = list(alex, listPath)
	require.Equal(t, newer.ID, first.Expenses[0].ID)
	require.NotNil(t, first.NextCursor)
	confirmed := list(alex, listPath+"&cursor="+*first.NextCursor).Expenses[0]
	require.Equal(t, receipt.ID, confirmed.ID)
	require.False(t, confirmed.NeedsItemClaimConfirmation)
	require.Equal(t, receipt.Shares, confirmed.Shares)
	require.True(t, list(sam, listPath).Expenses[0].NeedsItemClaimConfirmation)
}

func TestItemClaimReminderFollowsEachPersonsOwnClaims(t *testing.T) {
	t.Parallel()
	server := apitest.NewServer(t)
	alex := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	sam := server.NewAuthenticatedClient(t, "sam@example.com", "Sam Chen")
	group := createHomeGroup(t, alex, sam.UserID)
	receipt := createItemizedExpense(t, alex, group.ID, sam.UserID)
	wine := "/v1/expenses/" + receipt.ID + "/items/" + lineID(t, receipt, "Wine") + "/claims"
	dessert := "/v1/expenses/" + receipt.ID + "/items/" + lineID(t, receipt, "Dessert") + "/claims"
	requireStored := func(client *apitest.Client, want expensetransport.Expense) {
		t.Helper()
		var stored expensetransport.Expense
		resp := client.RequestJSON(t, http.MethodGet, "/v1/expenses/"+receipt.ID, nil, &stored)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, want, stored)
	}
	claim := func(client *apitest.Client, path string, body expensesapi.ClaimItemRequestBody) {
		t.Helper()
		var claimed expensetransport.Expense
		resp := client.RequestJSON(t, http.MethodPost, path, body, &claimed)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		requireStored(client, claimed)
	}
	unclaim := func(client *apitest.Client, path string, personID string) {
		t.Helper()
		var unclaimed expensetransport.Expense
		resp := client.RequestJSON(t, http.MethodDelete, path+"/"+personID, nil, &unclaimed)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		requireStored(client, unclaimed)
	}
	requireReminder := func(client *apitest.Client, want bool) {
		t.Helper()
		var expense expensetransport.Expense
		resp := client.RequestJSON(t, http.MethodGet, "/v1/expenses/"+receipt.ID, nil, &expense)
		require.Equal(t, http.StatusOK, resp.StatusCode)
		require.Equal(t, want, expense.NeedsItemClaimConfirmation)
	}

	requireReminder(alex, true)
	requireReminder(sam, true)

	claim(alex, wine, expensesapi.ClaimItemRequestBody{Everyone: true})
	requireReminder(alex, true)
	requireReminder(sam, true)

	unclaim(sam, wine, sam.UserID)
	requireReminder(sam, false)
	claim(alex, wine, expensesapi.ClaimItemRequestBody{PersonID: sam.UserID})
	requireReminder(sam, false)

	unclaim(alex, wine, alex.UserID)
	requireReminder(alex, true)
	claim(alex, wine, expensesapi.ClaimItemRequestBody{})
	requireReminder(alex, false)
	unclaim(alex, wine, alex.UserID)
	requireReminder(alex, true)

	claim(sam, dessert, expensesapi.ClaimItemRequestBody{})
	requireReminder(alex, false)
}

func TestItemClaimForEveryone(t *testing.T) {
	t.Parallel()
	server := apitest.NewServer(t)
	alex := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	sam := server.NewAuthenticatedClient(t, "sam@example.com", "Sam Chen")
	group := createHomeGroup(t, alex, sam.UserID)
	receipt := createItemizedExpense(t, alex, group.ID, sam.UserID)
	path := "/v1/expenses/" + receipt.ID + "/items/" + lineID(t, receipt, "Wine") + "/claims"
	resp := alex.RequestJSON(t, http.MethodPost, path, expensesapi.ClaimItemRequestBody{Everyone: true, PersonID: sam.UserID}, nil)
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	var shared expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodPost, path, expensesapi.ClaimItemRequestBody{Everyone: true}, &shared)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	grandmaID := memberID(t, group, "Grandma")
	require.ElementsMatch(t, []string{alex.UserID, sam.UserID, grandmaID}, linePeople(t, shared, "Wine"))

	var repeated expensetransport.Expense
	resp = sam.RequestJSON(t, http.MethodPost, path, expensesapi.ClaimItemRequestBody{Everyone: true}, &repeated)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Equal(t, shared.UpdatedBy.ID, repeated.UpdatedBy.ID)
	require.Equal(t, shared.Shares, repeated.Shares)

	var optedOut expensetransport.Expense
	resp = sam.RequestJSON(t, http.MethodDelete, path+"/"+sam.UserID, nil, &optedOut)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.ElementsMatch(t, []string{alex.UserID, grandmaID}, linePeople(t, optedOut, "Wine"))
}

func TestConcurrentUnclaimsOfARepeatingLine(t *testing.T) {
	t.Parallel()

	server := apitest.NewServer(t)
	alex := server.NewAuthenticatedClient(t, "alex@example.com", "Alex Rivera")
	sam := server.NewAuthenticatedClient(t, "sam@example.com", "Sam Chen")

	group := createHomeGroup(t, alex, sam.UserID)
	grandmaID := memberID(t, group, "Grandma")

	var created expensetransport.Expense
	resp := alex.RequestJSON(t, http.MethodPost, "/v1/expenses", expensetransport.Input{
		GroupID:     &group.ID,
		Description: "Sunday suppers",
		Currency:    "USD",
		TotalMinor:  1200,
		Date:        "2026-11-20",
		Repeat:      "monthly",
		Payers:      []expensetransport.PayerInput{{PersonID: alex.UserID, PaidMinor: 1200}},
		Split: expensetransport.SplitInput{
			Method: "itemized",
			Items:  []expensetransport.ItemInput{{Name: "Wine", AmountMinor: 1200, PersonIDs: []string{sam.UserID, grandmaID}}},
		},
	}, &created)
	require.Equal(t, http.StatusCreated, resp.StatusCode)
	require.Equal(t, "monthly", created.Repeat)
	wineID := lineID(t, created, "Wine")

	responses := claimConcurrently(t, server.URL(), created.ID, []concurrentClaim{
		{method: http.MethodDelete, token: alex.SessionToken, itemID: wineID, personID: sam.UserID},
		{method: http.MethodDelete, token: alex.SessionToken, itemID: wineID, personID: grandmaID},
	})
	require.Equal(t, []int{http.StatusOK, http.StatusUnprocessableEntity}, claimStatuses(responses))

	var refusal sharedapi.ErrorModel
	for _, response := range responses {
		if response.status == http.StatusUnprocessableEntity {
			require.NoError(t, json.Unmarshal(response.body, &refusal))
		}
	}
	if diff := cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "a repeating expense cannot have unclaimed lines",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, refusal); diff != "" {
		t.Errorf("refusal mismatch (-want +got):\n%s", diff)
	}

	var reread expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodGet, "/v1/expenses/"+created.ID, nil, &reread)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	samPerson := memberPerson(t, group, "Sam Chen")
	grandmaPerson := memberPerson(t, group, "Grandma")
	wantRemaining := []string{sam.UserID}
	left := samPerson
	if people := linePeople(t, reread, "Wine"); len(people) == 1 && people[0] == grandmaID {
		wantRemaining = []string{grandmaID}
		left = grandmaPerson
	}
	want := created
	want.Items = withLinePeople(created.Items, "Wine", wantRemaining)
	want.Shares = []expensetransport.Share{{Person: left, OwedMinor: 1200}}
	want.UpdatedAt = reread.UpdatedAt
	if diff := cmp.Diff(want, reread); diff != "" {
		t.Errorf("unclaimed expense mismatch (-want +got):\n%s", diff)
	}
}

func createHomeGroup(t *testing.T, client *apitest.Client, samID string) groupsapi.GroupBody {
	t.Helper()

	var group groupsapi.GroupBody
	resp := client.RequestJSON(t, http.MethodPost, "/v1/groups", groupsapi.CreateGroupRequestBody{
		Name:            "Home",
		Kind:            "home",
		DefaultCurrency: "USD",
		Members: []groupsapi.MemberRequestBody{
			{PersonID: &samID},
			{Name: "Grandma"},
		},
	}, &group)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Len(t, group.Members, 3)

	return group
}

func createItemizedExpense(t *testing.T, client *apitest.Client, groupID string, samID string) expensetransport.Expense {
	t.Helper()

	var created expensetransport.Expense
	resp := client.RequestJSON(t, http.MethodPost, "/v1/expenses", expensetransport.Input{
		GroupID:     &groupID,
		Description: "Dinner at Lupa",
		Currency:    "USD",
		TotalMinor:  5420,
		Date:        "2026-11-20",
		Payers:      []expensetransport.PayerInput{{PersonID: client.UserID, PaidMinor: 5420}},
		Split: expensetransport.SplitInput{
			Method: "itemized",
			Items: []expensetransport.ItemInput{
				{Name: "Pasta", AmountMinor: 2400, PersonIDs: []string{samID}},
				{Name: "Wine", AmountMinor: 1200},
				{Name: "Dessert", AmountMinor: 1200},
			},
			ExtrasMinor: 620,
		},
	}, &created)
	require.Equal(t, http.StatusCreated, resp.StatusCode)

	return created
}

func memberID(t *testing.T, group groupsapi.GroupBody, name string) string {
	t.Helper()

	return memberPerson(t, group, name).ID
}

func memberPerson(t *testing.T, group groupsapi.GroupBody, name string) persontransport.Person {
	t.Helper()

	for _, member := range group.Members {
		if member.Name == name {
			return member.Person
		}
	}
	t.Fatalf("group has no member named %q", name)

	return persontransport.Person{}
}

func fetchHistory(t *testing.T, client *apitest.Client, expenseID string) activityapi.ExpenseHistoryResponseBody {
	t.Helper()

	var history activityapi.ExpenseHistoryResponseBody
	resp := client.RequestJSON(t, http.MethodGet, "/v1/expenses/"+expenseID+"/history", nil, &history)
	require.Equal(t, http.StatusOK, resp.StatusCode)

	return history
}

func historyActivity(t *testing.T, history activityapi.ExpenseHistoryResponseBody, kind string, itemName string) activityapi.ActivityBody {
	t.Helper()

	for _, activity := range history.Activities {
		if activity.Kind == kind && activity.Payload.ItemName == itemName {
			return activity
		}
	}
	t.Fatalf("history has no %s activity for line %q", kind, itemName)

	return activityapi.ActivityBody{}
}

func lineID(t *testing.T, expense expensetransport.Expense, name string) string {
	t.Helper()

	for _, item := range expense.Items {
		if item.Name == name {
			return item.ID
		}
	}
	t.Fatalf("expense has no line named %q", name)

	return ""
}

func lineIDs(expense expensetransport.Expense) []string {
	out := make([]string, 0, len(expense.Items))
	for _, item := range expense.Items {
		out = append(out, item.ID)
	}

	return out
}

func linePeople(t *testing.T, expense expensetransport.Expense, name string) []string {
	t.Helper()

	for _, item := range expense.Items {
		if item.Name == name {
			return item.PersonIDs
		}
	}
	t.Fatalf("expense has no line named %q", name)

	return nil
}

func withLinePeople(items []expensetransport.Item, name string, personIDs []string) []expensetransport.Item {
	out := make([]expensetransport.Item, 0, len(items))
	for _, item := range items {
		copied := item
		if item.Name == name {
			copied.PersonIDs = personIDs
		}
		out = append(out, copied)
	}

	return out
}

func sharesOwed(shares []expensetransport.Share, owed map[string]int64) []expensetransport.Share {
	out := make([]expensetransport.Share, 0, len(shares))
	for _, share := range shares {
		copied := share
		copied.OwedMinor = owed[share.Person.ID]
		out = append(out, copied)
	}

	return out
}

func owedMinutes(shares []expensetransport.Share) []int64 {
	out := make([]int64, 0, len(shares))
	for _, share := range shares {
		out = append(out, share.OwedMinor)
	}

	return out
}

type concurrentClaim struct {
	method   string
	token    string
	itemID   string
	personID string
}

type claimResponse struct {
	status int
	body   []byte
	err    error
}

// claimConcurrently fires the claims at once so the test sees whether two claim
// changes on one expense lose each other.
func claimConcurrently(t *testing.T, baseURL string, expenseID string, claims []concurrentClaim) []claimResponse {
	t.Helper()

	start := make(chan struct{})
	results := make(chan claimResponse, len(claims))
	var wait sync.WaitGroup
	for _, claim := range claims {
		wait.Add(1)
		go func() {
			defer wait.Done()
			<-start
			path := baseURL + "/v1/expenses/" + expenseID + "/items/" + claim.itemID + "/claims"
			if claim.method == http.MethodDelete {
				path += "/" + claim.personID
			}
			results <- sendClaim(claim.method, path, claim.token, claim.personID)
		}()
	}
	close(start)
	wait.Wait()
	close(results)

	responses := make([]claimResponse, 0, len(claims))
	for result := range results {
		require.NoError(t, result.err)
		responses = append(responses, result)
	}

	return responses
}

func claimStatuses(responses []claimResponse) []int {
	out := make([]int, 0, len(responses))
	for _, response := range responses {
		out = append(out, response.status)
	}
	slices.Sort(out)

	return out
}

func sendClaim(method string, url string, token string, personID string) claimResponse {
	var body io.Reader
	if method != http.MethodDelete {
		payload, err := json.Marshal(expensesapi.ClaimItemRequestBody{PersonID: personID})
		if err != nil {
			return claimResponse{err: err}
		}
		body = bytes.NewReader(payload)
	}
	request, err := http.NewRequest(method, url, body)
	if err != nil {
		return claimResponse{err: err}
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+token)
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		return claimResponse{err: err}
	}
	defer func() { _ = response.Body.Close() }()
	read, readErr := io.ReadAll(response.Body)

	return claimResponse{status: response.StatusCode, body: read, err: readErr}
}
