package reportwebhook

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
	"github.com/stretchr/testify/require"
)

func TestPostBody(t *testing.T) {
	var got payload
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.Equal(t, "POST", r.Method)
		require.NoError(t, json.NewDecoder(r.Body).Decode(&got))
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()
	report := domainreport.Report{ID: uuid.New(), ReporterID: uuid.New(), TargetID: uuid.New(), Kind: domainreport.KindComment, Reason: domainreport.ReasonSpam, Snapshot: "snapshot", Details: "details", CreatedAt: time.Now().UTC()}
	require.NoError(t, NewGateway(srv.URL).Post(context.Background(), report))
	summary := "New ChipIn report " + report.ID.String() + ": comment, spam. snapshot details"
	require.Equal(t, summary, got.Text)
	require.Equal(t, summary, got.Content)
	require.Equal(t, report.ID.String(), got.Report.ID)
	require.Equal(t, report.TargetID.String(), got.Report.TargetID)
	require.Equal(t, report.ReporterID.String(), got.Report.ReporterID)
	require.Empty(t, cmp.Diff(allowedMentions{Parse: []string{}}, got.AllowedMentions))
}

func TestPostErrorDoesNotContainWebhookPath(t *testing.T) {
	srv := httptest.NewServer(http.NotFoundHandler())
	path := "/secret-webhook-token"
	srv.Close()
	err := NewGateway(srv.URL+path).Post(context.Background(), domainreport.Report{ID: uuid.New(), TargetID: uuid.New(), ReporterID: uuid.New()})
	require.Error(t, err)
	require.NotContains(t, err.Error(), path)
}

func TestPostDoesNotFollowRedirect(t *testing.T) {
	secondRequests := 0
	second := httptest.NewServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { secondRequests++ }))
	defer second.Close()
	first := httptest.NewServer(http.RedirectHandler(second.URL, http.StatusTemporaryRedirect))
	defer first.Close()
	err := NewGateway(first.URL).Post(context.Background(), domainreport.Report{ID: uuid.New(), TargetID: uuid.New(), ReporterID: uuid.New()})
	require.Error(t, err)
	require.Zero(t, secondRequests)
}

func TestPostEscapesSnapshotInSlackText(t *testing.T) {
	var got payload
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		require.NoError(t, json.NewDecoder(r.Body).Decode(&got))
		w.WriteHeader(http.StatusNoContent)
	}))
	defer srv.Close()
	err := NewGateway(srv.URL).Post(context.Background(), domainreport.Report{ID: uuid.New(), TargetID: uuid.New(), ReporterID: uuid.New(), Kind: domainreport.KindExpense, Reason: domainreport.ReasonSpam, Snapshot: "<!channel> & <@U123>"})
	require.NoError(t, err)
	require.Contains(t, got.Text, "&lt;!channel&gt; &amp; &lt;@U123&gt;")
}
