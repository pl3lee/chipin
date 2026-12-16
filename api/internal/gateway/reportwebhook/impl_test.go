package reportwebhook

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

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
}

func TestPostTimesOutOnSlowServer(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { time.Sleep(6 * time.Second) }))
	defer srv.Close()
	err := NewGateway(srv.URL).Post(context.Background(), domainreport.Report{ID: uuid.New(), TargetID: uuid.New(), ReporterID: uuid.New()})
	require.Error(t, err)
}
