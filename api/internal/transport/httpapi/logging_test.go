package httpapi

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/go-chi/chi/v5"
	"github.com/google/go-cmp/cmp"
	"github.com/google/go-cmp/cmp/cmpopts"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/observability"
	"github.com/stretchr/testify/require"
)

func useCaptureHandler(t *testing.T) *captureHandler {
	t.Helper()
	handler := newCaptureHandler()
	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previousDefault) })
	return handler
}

func TestRequestLoggingMiddlewareLogsOnlySafeFields(t *testing.T) {
	handler := useCaptureHandler(t)
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/v1/expenses/{id}", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	req := httptest.NewRequest(http.MethodGet, "/v1/expenses/0195df03-b401-7000-8000-000000000099?token=hunter2-secret&name=Ada", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	requestID := rec.Header().Get("X-Request-ID")
	require.NotEmpty(t, requestID)
	_, err := uuid.Parse(requestID)
	require.NoError(t, err)
	records := handler.Records()
	require.Len(t, records, 1)
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelInfo,
		Message: observability.HTTPRequestMessage,
		Attrs: map[string]any{
			"method":      http.MethodGet,
			"route":       "/v1/expenses/{id}",
			"status":      int64(http.StatusOK),
			"duration_ms": int64(0),
			"request_id":  requestID,
		},
	}, records[0], cmpopts.IgnoreMapEntries(func(key string, _ any) bool { return key == "duration_ms" })))
	joined := recordAttrsText(records[0])
	require.NotContains(t, joined, "hunter2-secret")
	require.NotContains(t, joined, "Ada")
	require.NotContains(t, joined, "0195df03-b401-7000-8000-000000000099")
	require.NotContains(t, joined, "token=")
}

func TestRequestLoggingMiddlewareDoesNotLogBodies(t *testing.T) {
	handler := useCaptureHandler(t)
	var handlerBody string
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/expenses", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(r.Body)
		require.NoError(t, err)
		handlerBody = string(body)
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte("{\"id\":\"exp-1\",\"note\":\"hunter2-response-secret\"}"))
	})
	req := httptest.NewRequest(http.MethodPost, "/v1/expenses", strings.NewReader("{\"description\":\"hunter2-request-secret\",\"password\":\"hunter2-password\"}"))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.JSONEq(t, "{\"description\":\"hunter2-request-secret\",\"password\":\"hunter2-password\"}", handlerBody)
	records := handler.Records()
	require.Len(t, records, 1)
	joined := recordAttrsText(records[0])
	require.NotContains(t, joined, "hunter2-request-secret")
	require.NotContains(t, joined, "hunter2-password")
	require.NotContains(t, joined, "hunter2-response-secret")
	require.NotContains(t, records[0].Attrs, "request_body")
	require.NotContains(t, records[0].Attrs, "response_body")
	require.NotContains(t, records[0].Attrs, "query_params")
	require.NotContains(t, records[0].Attrs, "path")
}

func TestRequestLoggingMiddlewareLogsOneSafeRecordFor500(t *testing.T) {
	handler := useCaptureHandler(t)
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/v1/expenses/{id}", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/problem+json")
		w.WriteHeader(http.StatusInternalServerError)
		_, _ = w.Write([]byte("{\"title\":\"Internal Server Error\",\"status\":500,\"detail\":\"hunter2-secret\",\"key\":\"internal_error\"}"))
	})
	req := httptest.NewRequest(http.MethodGet, "/v1/expenses/42", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusInternalServerError, rec.Code)
	records := handler.Records()
	require.Len(t, records, 1)
	require.Equal(t, slog.LevelError, records[0].Level)
	require.Empty(t, cmp.Diff(map[string]any{
		"method": http.MethodGet,
		"route":  "/v1/expenses/{id}",
		"status": int64(http.StatusInternalServerError),
	}, pickAttrs(records[0], "method", "route", "status")))
	require.NotContains(t, recordAttrsText(records[0]), "hunter2-secret")
}

func TestRequestLoggingMiddlewareSkipsHealthzButIssuesRequestID(t *testing.T) {
	handler := useCaptureHandler(t)
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/healthz", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	req := httptest.NewRequest(http.MethodGet, "/healthz", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusOK, rec.Code)
	require.NotEmpty(t, rec.Header().Get("X-Request-ID"))
	require.Empty(t, handler.Records())
}

func TestRequestLoggingMiddlewareDoesNotLogTelemetryRelay(t *testing.T) {
	handler := useCaptureHandler(t)
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Post("/v1/telemetry", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusNoContent) })
	req := httptest.NewRequest(http.MethodPost, "/v1/telemetry", strings.NewReader("{\"platform\":\"web\",\"event\":\"api_failed\"}"))
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNoContent, rec.Code)
	require.Empty(t, handler.Records())
}

func TestRequestIDMiddlewarePreservesValidAndReplacesInvalidID(t *testing.T) {
	t.Parallel()
	cases := []struct {
		name    string
		inbound string
	}{
		{name: "valid preserved", inbound: uuid.NewString()},
		{name: "invalid replaced", inbound: "hunter2-secret?token=x"},
		{name: "missing generated", inbound: ""},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var ctxID string
			handler := requestIDMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				ctxID = observability.RequestID(r.Context())
				w.WriteHeader(http.StatusOK)
			}))
			req := httptest.NewRequest(http.MethodGet, "/v1/expenses", nil)
			if tc.inbound != "" {
				req.Header.Set("X-Request-ID", tc.inbound)
			}
			rec := httptest.NewRecorder()
			handler.ServeHTTP(rec, req)
			headerID := rec.Header().Get("X-Request-ID")
			require.NotEmpty(t, headerID)
			_, err := uuid.Parse(headerID)
			require.NoError(t, err)
			require.Equal(t, headerID, ctxID)
			if tc.name == "valid preserved" {
				require.Equal(t, tc.inbound, headerID)
			} else {
				require.NotEqual(t, tc.inbound, headerID)
			}
		})
	}
}

func TestRequestLoggingMiddlewareUnmatchedRouteIsNotRawPath(t *testing.T) {
	handler := useCaptureHandler(t)
	router := chi.NewRouter()
	router.Use(requestLoggingMiddleware)
	router.Get("/v1/known", func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusOK) })
	req := httptest.NewRequest(http.MethodGet, "/v1/expenses/42?token=hunter2-secret", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)
	require.Equal(t, http.StatusNotFound, rec.Code)
	records := handler.Records()
	require.Len(t, records, 1)
	require.Equal(t, "unmatched", records[0].Attrs["route"])
	require.NotContains(t, recordAttrsText(records[0]), "hunter2-secret")
	require.NotContains(t, recordAttrsText(records[0]), "/v1/expenses/42")
}

type capturedRecord struct {
	Level   slog.Level
	Message string
	Attrs   map[string]any
}

type captureHandler struct {
	mu      sync.Mutex
	records []capturedRecord
}

func newCaptureHandler() *captureHandler                           { return &captureHandler{} }
func (h *captureHandler) Enabled(context.Context, slog.Level) bool { return true }
func (h *captureHandler) Handle(_ context.Context, record slog.Record) error {
	attrs := make(map[string]any, record.NumAttrs())
	record.Attrs(func(attr slog.Attr) bool { attrs[attr.Key] = attr.Value.Any(); return true })
	h.mu.Lock()
	defer h.mu.Unlock()
	h.records = append(h.records, capturedRecord{Level: record.Level, Message: record.Message, Attrs: attrs})
	return nil
}
func (h *captureHandler) WithAttrs([]slog.Attr) slog.Handler { return h }
func (h *captureHandler) WithGroup(string) slog.Handler      { return h }
func (h *captureHandler) Records() []capturedRecord {
	h.mu.Lock()
	defer h.mu.Unlock()
	records := make([]capturedRecord, len(h.records))
	copy(records, h.records)
	return records
}

func recordAttrsText(record capturedRecord) string {
	var b strings.Builder
	for key, value := range record.Attrs {
		fmt.Fprintf(&b, "%s=%v ", key, value)
	}
	return b.String()
}

func pickAttrs(record capturedRecord, keys ...string) map[string]any {
	out := make(map[string]any, len(keys))
	for _, key := range keys {
		out[key] = record.Attrs[key]
	}
	return out
}

func TestRequestLoggingMiddlewareReplacesUnknownMethod(t *testing.T) {
	handler := useCaptureHandler(t)
	inner := http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusOK)
	})
	req := httptest.NewRequest("BREW", "/v1/expenses", nil)
	rec := httptest.NewRecorder()
	requestLoggingMiddleware(inner).ServeHTTP(rec, req)

	require.Equal(t, http.StatusOK, rec.Code)
	records := handler.Records()
	require.Len(t, records, 1)
	require.Equal(t, "UNKNOWN", records[0].Attrs["method"])
	require.NotContains(t, recordAttrsText(records[0]), "BREW")
}
