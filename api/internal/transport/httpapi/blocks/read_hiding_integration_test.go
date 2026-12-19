//go:build integration

package blocks_test

import (
	"net/http"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/activity"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	expensesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/expenses"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	peopleapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/people"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	"github.com/stretchr/testify/require"
)

func TestBlockHidesCommentsActivityAndPeopleForBlocker(t *testing.T) {
	t.Parallel()
	server := apitest.NewServer(t)
	a := server.NewAuthenticatedClient(t, uuid.NewString()+"@example.test", "Person A")
	b := server.NewAuthenticatedClient(t, uuid.NewString()+"@example.test", "Person B")
	c := server.NewAuthenticatedClient(t, uuid.NewString()+"@example.test", "Person C")
	var group struct {
		ID string `json:"id"`
	}
	response := a.RequestJSON(t, http.MethodPost, "/v1/groups", map[string]any{
		"name": "Shared group", "kind": "other", "default_currency": "USD",
		"members": []map[string]string{{"person_id": b.UserID}, {"person_id": c.UserID}},
	}, &group)
	require.Equal(t, http.StatusOK, response.StatusCode)
	var expense expensetransport.Expense
	response = a.RequestJSON(t, http.MethodPost, "/v1/expenses", expensetransport.Input{
		GroupID: &group.ID, Description: "Dinner", Currency: "USD", TotalMinor: 900, Date: "2026-12-15",
		Payers: []expensetransport.PayerInput{{PersonID: a.UserID, PaidMinor: 900}},
		Split:  expensetransport.SplitInput{Method: "equal", Participants: []expensetransport.ParticipantInput{{PersonID: a.UserID}, {PersonID: b.UserID}, {PersonID: c.UserID}}},
	}, &expense)
	require.Equal(t, http.StatusCreated, response.StatusCode)
	for _, client := range []*apitest.Client{a, b, c} {
		response = client.RequestJSON(t, http.MethodPost, "/v1/activity/read", map[string]any{}, nil)
		require.Equal(t, http.StatusNoContent, response.StatusCode)
	}
	var comment struct {
		ID string `json:"id"`
	}
	response = b.RequestJSON(t, http.MethodPost, "/v1/expenses/"+expense.ID+"/comments", map[string]string{"body": "B's comment"}, &comment)
	require.Equal(t, http.StatusCreated, response.StatusCode)

	response = a.RequestJSON(t, http.MethodPost, "/v1/blocks", map[string]string{"person_id": b.UserID}, nil)
	require.Equal(t, http.StatusNoContent, response.StatusCode)

	assertCommentReadState(t, a, expense.ID, b.UserID, 0, 0)
	assertCommentReadState(t, c, expense.ID, b.UserID, 1, 1)
	assertPeopleExcludes(t, a, b.UserID)
	assertPeopleExcludes(t, b, a.UserID)

	response = a.RequestJSON(t, http.MethodDelete, "/v1/blocks/"+b.UserID, nil, nil)
	require.Equal(t, http.StatusNoContent, response.StatusCode)
	assertCommentReadState(t, a, expense.ID, b.UserID, 1, 1)
	var people peopleapi.ListPeopleResponseBody
	response = a.RequestJSON(t, http.MethodGet, "/v1/people", nil, &people)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Contains(t, personIDs(people.People), b.UserID)
}

func assertCommentReadState(t *testing.T, client *apitest.Client, expenseID, actorID string, wantCount int, wantUnread int64) {
	t.Helper()
	var comments expensesapi.ListCommentsResponseBody
	response := client.RequestJSON(t, http.MethodGet, "/v1/expenses/"+expenseID+"/comments", nil, &comments)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Len(t, comments.Comments, wantCount)
	if wantCount == 1 {
		require.Equal(t, actorID, comments.Comments[0].Author.ID)
	}

	var detail expensetransport.Expense
	response = client.RequestJSON(t, http.MethodGet, "/v1/expenses/"+expenseID, nil, &detail)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Equal(t, wantCount, detail.CommentCount)

	var list expensesapi.ListExpensesResponseBody
	require.NotNil(t, detail.GroupID)
	response = client.RequestJSON(t, http.MethodGet, "/v1/expenses?group_id="+*detail.GroupID, nil, &list)
	require.Equal(t, http.StatusOK, response.StatusCode)
	listed, found := findExpense(list.Expenses, expenseID)
	require.True(t, found)
	require.Equal(t, wantCount, listed.CommentCount)

	var history activity.ExpenseHistoryResponseBody
	response = client.RequestJSON(t, http.MethodGet, "/v1/expenses/"+expenseID+"/history", nil, &history)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Equal(t, wantCount, countCommentActivities(history.Activities, actorID))

	var feed activity.ListActivitiesResponseBody
	response = client.RequestJSON(t, http.MethodGet, "/v1/activity?group_id="+*detail.GroupID, nil, &feed)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Equal(t, wantCount, countCommentActivities(feed.Activities, actorID))

	var unread activity.UnreadCountResponseBody
	response = client.RequestJSON(t, http.MethodGet, "/v1/activity/unread-count", nil, &unread)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.Empty(t, cmp.Diff(activity.UnreadCountResponseBody{Count: wantUnread}, unread))
}

func countCommentActivities(activities []activity.ActivityBody, actorID string) int {
	count := 0
	for _, item := range activities {
		if item.Kind == "comment_added" && item.Actor != nil && item.Actor.ID == actorID {
			count++
		}
	}
	return count
}

func assertPeopleExcludes(t *testing.T, client *apitest.Client, hiddenID string) {
	t.Helper()
	var body peopleapi.ListPeopleResponseBody
	response := client.RequestJSON(t, http.MethodGet, "/v1/people", nil, &body)
	require.Equal(t, http.StatusOK, response.StatusCode)
	require.NotContains(t, personIDs(body.People), hiddenID)
}

func personIDs(people []persontransport.Person) []string {
	ids := make([]string, 0, len(people))
	for _, person := range people {
		ids = append(ids, person.ID)
	}
	return ids
}

func findExpense(expenses []expensetransport.Expense, expenseID string) (expensetransport.Expense, bool) {
	for _, expense := range expenses {
		if expense.ID == expenseID {
			return expense, true
		}
	}
	return expensetransport.Expense{}, false
}
