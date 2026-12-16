//go:build integration

package reports_test

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	meapi "github.com/pl3lee/chipin/api/internal/api/me"
	"github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/stretchr/testify/require"
)

type webhookBody struct {
	Report struct {
		ID string `json:"id"`
	} `json:"report"`
}

func TestReportsIntegration(t *testing.T) {
	t.Parallel()
	webhookReceived := make(chan webhookBody, 8)
	webhook := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var b webhookBody
		_ = json.NewDecoder(r.Body).Decode(&b)
		webhookReceived <- b
		w.WriteHeader(http.StatusNoContent)
	}))
	defer webhook.Close()
	server := apitest.NewServer(t, apitest.WithLocalAuthBypass(), apitest.WithReportWebhookURL(webhook.URL))
	var me meapi.MeResponseBody
	resp := server.RequestJSON(t, nil, http.MethodGet, "/v1/me", nil, &me)
	require.Equal(t, http.StatusOK, resp.StatusCode)
	token := resp.Header.Get("Authorization")
	caller := uuid.MustParse(me.ID)
	groupID, otherID, expenseID, commentID, ownCommentID := uuid.New(), uuid.New(), uuid.New(), uuid.New(), uuid.New()
	_, err := server.Pool().Exec(t.Context(), `INSERT INTO groups(id,name,default_currency,invite_token,created_by_user_id) VALUES($1,'Report test','USD',$2,$3)`, groupID, uuid.NewString(), caller)
	require.NoError(t, err)
	_, err = server.Pool().Exec(t.Context(), `INSERT INTO group_members(group_id,user_id) VALUES($1,$2)`, groupID, caller)
	require.NoError(t, err)
	_, err = server.Pool().Exec(t.Context(), `INSERT INTO users(id,name,email) VALUES($1,'Other person','other@example.test')`, otherID)
	require.NoError(t, err)
	lo, hi := caller, otherID
	if lo.String() > hi.String() {
		lo, hi = hi, lo
	}
	_, err = server.Pool().Exec(t.Context(), `INSERT INTO friendships(user_low_id,user_high_id) VALUES($1,$2)`, lo, hi)
	require.NoError(t, err)
	_, err = server.Pool().Exec(t.Context(), `INSERT INTO expenses(id,group_id,kind,description,currency,total_minor,split_method,expense_date,created_by_user_id,updated_by_user_id,notes) VALUES($1,$2,'expense','Dinner','USD',1000,'equal',CURRENT_DATE,$3,$3,'receipt notes')`, expenseID, groupID, caller)
	require.NoError(t, err)
	_, err = server.Pool().Exec(t.Context(), `INSERT INTO expense_comments(id,expense_id,user_id,body) VALUES($1,$3,$2,'bad comment'),($4,$3,$5,'my comment')`, commentID, otherID, expenseID, ownCommentID, caller)
	require.NoError(t, err)
	targets := []struct {
		kind     string
		id       uuid.UUID
		person   *uuid.UUID
		snapshot string
	}{{"comment", commentID, &otherID, "bad comment"}, {"expense", expenseID, nil, "Dinner"}, {"person", otherID, &otherID, "Other person"}, {"group", groupID, nil, "Report test"}}
	var webhookTarget string
	for _, target := range targets {
		var created struct {
			ID        string    `json:"id"`
			CreatedAt time.Time `json:"created_at"`
		}
		resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/reports", map[string]string{"kind": target.kind, "target_id": target.id.String(), "reason": "spam"}, &created, apitest.WithHeader("Authorization", token))
		require.Equal(t, http.StatusCreated, resp.StatusCode)
		var snapshot string
		var reported *uuid.UUID
		err = server.Pool().QueryRow(t.Context(), `SELECT snapshot,reported_person_id FROM content_reports WHERE id=$1`, uuid.MustParse(created.ID)).Scan(&snapshot, &reported)
		require.NoError(t, err)
		require.Contains(t, snapshot, target.snapshot)
		require.Equal(t, target.person, reported)
		if target.kind == "group" {
			webhookTarget = created.ID
		}
	}
	var problem shared.ErrorModel
	for _, target := range []struct {
		kind string
		id   uuid.UUID
	}{{"comment", uuid.New()}, {"expense", uuid.New()}, {"person", uuid.New()}} {
		resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/reports", map[string]string{"kind": target.kind, "target_id": target.id.String(), "reason": "spam"}, &problem, apitest.WithHeader("Authorization", token))
		require.Equal(t, http.StatusNotFound, resp.StatusCode)
	}
	for _, id := range []uuid.UUID{ownCommentID, caller} {
		kind := "comment"
		if id == caller {
			kind = "person"
		}
		resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/reports", map[string]string{"kind": kind, "target_id": id.String(), "reason": "other"}, &problem, apitest.WithHeader("Authorization", token))
		require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
		require.Equal(t, shared.ErrorKeyCannotReportSelf, problem.Key)
	}
	resp = server.RequestJSON(t, nil, http.MethodPost, "/v1/reports", map[string]string{"kind": "group", "target_id": groupID.String(), "reason": "other", "details": string(make([]rune, 1001))}, &problem, apitest.WithHeader("Authorization", token))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	deadline := time.After(3 * time.Second)
	for {
		select {
		case body := <-webhookReceived:
			if body.Report.ID == webhookTarget {
				return
			}
		case <-deadline:
			t.Fatal("webhook report id was not received")
		}
	}
}
