//go:build integration
// +build integration

package expenses_test

import (
	"bytes"
	"encoding/json"
	"io"
	"net/http"
	"sync"
	"testing"

	"github.com/google/go-cmp/cmp"
	activityapi "github.com/pl3lee/chipin/api/internal/api/activity"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	expensetransport "github.com/pl3lee/chipin/api/internal/api/expensetransport"
	groupsapi "github.com/pl3lee/chipin/api/internal/api/groups"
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
	resp := alex.RequestJSON(t, http.MethodPost, claimsPath, map[string]any{"person_id": sam.UserID}, &claimed)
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

	var unclaimed expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodDelete, claimsPath+"/"+sam.UserID, nil, &unclaimed)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	restored := created
	restored.UpdatedAt = unclaimed.UpdatedAt
	if diff := cmp.Diff(restored, unclaimed); diff != "" {
		t.Errorf("unclaimed expense mismatch (-want +got):\n%s", diff)
	}

	type historyRow struct {
		Kind     string
		ItemName string
	}
	var history activityapi.ExpenseHistoryResponseBody
	resp = alex.RequestJSON(t, http.MethodGet, "/v1/expenses/"+created.ID+"/history", nil, &history)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	got := make([]historyRow, 0, len(history.Activities))
	for _, entry := range history.Activities {
		got = append(got, historyRow{Kind: entry.Kind, ItemName: entry.Payload.ItemName})
	}
	wantHistory := []historyRow{
		{Kind: "item_unclaimed", ItemName: "Wine"},
		{Kind: "item_claimed", ItemName: "Wine"},
		{Kind: "expense_created"},
	}
	if diff := cmp.Diff(wantHistory, got); diff != "" {
		t.Errorf("history mismatch (-want +got):\n%s", diff)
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

	claimConcurrently(t, server.URL(), created.ID, []concurrentClaim{
		{token: alex.SessionToken, itemID: wineID, personID: sam.UserID},
		{token: alex.SessionToken, itemID: dessertID, personID: grandmaID},
	})

	var reread expensetransport.Expense
	resp = alex.RequestJSON(t, http.MethodGet, "/v1/expenses/"+created.ID, nil, &reread)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	if diff := cmp.Diff([]string{sam.UserID}, linePeople(t, reread, "Wine")); diff != "" {
		t.Errorf("wine people mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]string{grandmaID}, linePeople(t, reread, "Dessert")); diff != "" {
		t.Errorf("dessert people mismatch (-want +got):\n%s", diff)
	}
	var owed int64
	for _, share := range reread.Shares {
		owed += share.OwedMinor
	}
	require.Equal(t, reread.TotalMinor, owed)
}

func createHomeGroup(t *testing.T, client *apitest.Client, samID string) groupsapi.GroupBody {
	t.Helper()

	var group groupsapi.GroupBody
	resp := client.RequestJSON(t, http.MethodPost, "/v1/groups", map[string]any{
		"name":             "Home",
		"kind":             "home",
		"default_currency": "USD",
		"members": []map[string]any{
			{"person_id": samID},
			{"name": "Grandma"},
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

	for _, member := range group.Members {
		if member.Name == name {
			return member.ID
		}
	}
	t.Fatalf("group has no member named %q", name)

	return ""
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
func claimConcurrently(t *testing.T, baseURL string, expenseID string, claims []concurrentClaim) {
	t.Helper()

	start := make(chan struct{})
	results := make(chan claimResponse, len(claims))
	var wait sync.WaitGroup
	for _, claim := range claims {
		wait.Add(1)
		go func() {
			defer wait.Done()
			<-start
			payload, err := json.Marshal(map[string]any{"person_id": claim.personID})
			if err != nil {
				results <- claimResponse{err: err}
				return
			}
			path := baseURL + "/v1/expenses/" + expenseID + "/items/" + claim.itemID + "/claims"
			results <- postJSON(path, claim.token, payload)
		}()
	}
	close(start)
	wait.Wait()
	close(results)

	var statuses []int
	for result := range results {
		require.NoError(t, result.err)
		statuses = append(statuses, result.status)
	}
	require.Equal(t, []int{http.StatusOK, http.StatusOK}, statuses)
}

func postJSON(url string, token string, payload []byte) claimResponse {
	request, err := http.NewRequest(http.MethodPost, url, bytes.NewReader(payload))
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
	body, readErr := io.ReadAll(response.Body)

	return claimResponse{status: response.StatusCode, body: body, err: readErr}
}
