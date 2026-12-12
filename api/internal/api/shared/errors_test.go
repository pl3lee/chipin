package shared

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/google/go-cmp/cmp"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/errlog"
	"github.com/pl3lee/chipin/api/internal/observability"
	"github.com/stretchr/testify/require"
)

func TestErrorModelShape(t *testing.T) {
	t.Parallel()

	err := BadRequest(ErrorKeyInvalidRequest, "invalid request")
	body, marshalErr := json.Marshal(err)
	require.NoError(t, marshalErr)

	var got map[string]any
	require.NoError(t, json.Unmarshal(body, &got))
	require.Empty(t, cmp.Diff(map[string]any{
		"title":  "Bad Request",
		"status": float64(http.StatusBadRequest),
		"detail": "invalid request",
		"key":    "invalid_request",
	}, got))
	require.NotContains(t, got, "errors")
}

func TestHumaErrorFactoryUsesKeyedErrorModel(t *testing.T) {
	t.Parallel()

	err := huma.Error500InternalServerError("database exploded", errors.New("connection refused"))
	body, marshalErr := json.Marshal(err)
	require.NoError(t, marshalErr)

	var got map[string]any
	require.NoError(t, json.Unmarshal(body, &got))
	require.Empty(t, cmp.Diff(map[string]any{
		"title":  "Internal Server Error",
		"status": float64(http.StatusInternalServerError),
		"detail": "Internal Server Error",
		"key":    "internal_error",
	}, got))
	require.NotContains(t, got, "errors")
}

func TestInternalErrorLogsCauseAndReturnsSanitizedModel(t *testing.T) {
	handler := newCaptureHandler()
	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	cause := errors.New("connection refused")
	err := InternalError(context.Background(), fmt.Errorf("load user: %w", cause))
	body, marshalErr := json.Marshal(err)
	require.NoError(t, marshalErr)

	var got map[string]any
	require.NoError(t, json.Unmarshal(body, &got))
	require.Empty(t, cmp.Diff(map[string]any{
		"title":  "Internal Server Error",
		"status": float64(http.StatusInternalServerError),
		"detail": "Internal Server Error",
		"key":    "internal_error",
	}, got))
	require.NotContains(t, got, "errors")

	records := handler.Records()
	require.Len(t, records, 1)
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelError,
		Message: "internal error",
		Attrs: map[string]any{
			"error_class": "internal_error",
		},
	}, records[0]))
}

func TestHumaFallbackLogsUnexpectedInternalErrorCause(t *testing.T) {
	handler := newCaptureHandler()
	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() {
		slog.SetDefault(previousDefault)
	})

	router := chi.NewRouter()
	api := humachi.New(router, huma.DefaultConfig("ChipIn API", "0.1.0"))
	huma.Get(api, "/explode", func(context.Context, *struct{}) (*struct{}, error) {
		return nil, fmt.Errorf("query failed: %w", errors.New("database unavailable"))
	})

	req := httptest.NewRequest(http.MethodGet, "/explode", nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, req)

	require.Equal(t, http.StatusInternalServerError, rec.Code)
	var got map[string]any
	require.NoError(t, json.NewDecoder(rec.Body).Decode(&got))
	require.Equal(t, "Internal Server Error", got["detail"])
	require.NotContains(t, got, "errors")

	records := handler.Records()
	require.Len(t, records, 1)
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelError,
		Message: "internal error",
		Attrs: map[string]any{
			"error_class": "internal_error",
		},
	}, records[0]))
}

func TestInternalErrorDoesNotLogOrReportRawCause(t *testing.T) {
	handler := newCaptureHandler()
	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previousDefault) })
	recorder := &fakeRecorder{}
	ctx := errlog.WithAnalytics(observability.WithRequestID(context.Background(), "0195df03-b401-7000-8000-000000000001"), recorder)
	err := InternalError(ctx, errors.New("dial postgres://user:hunter2-secret@db/expenses?token=x"))
	require.Equal(t, "internal_error", string(err.(*ErrorModel).Key))
	records := handler.Records()
	require.Len(t, records, 1)
	require.Empty(t, cmp.Diff(capturedRecord{
		Level:   slog.LevelError,
		Message: "internal error",
		Attrs: map[string]any{
			"error_class": "internal_error",
			"request_id":  "0195df03-b401-7000-8000-000000000001",
		},
	}, records[0]))
	require.Len(t, recorder.exceptions, 1)
	require.Equal(t, domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: "internal_error"}, recorder.exceptions[0])
}

func TestLogPanicDoesNotLogOrReportRawMessage(t *testing.T) {
	handler := newCaptureHandler()
	previousDefault := slog.Default()
	slog.SetDefault(slog.New(handler))
	t.Cleanup(func() { slog.SetDefault(previousDefault) })
	recorder := &fakeRecorder{}
	ctx := errlog.WithAnalytics(context.Background(), recorder)
	LogPanic(ctx, "boom hunter2-secret from postgres://user:hunter2-secret@db")
	records := handler.Records()
	require.Len(t, records, 1)
	require.Equal(t, loggedRecordMessage(records[0]), "panic")
	require.Equal(t, "panic", records[0].Attrs["error_class"])
	require.NotContains(t, records[0].Attrs, "panic")
	stack, ok := records[0].Attrs["stack"].(string)
	require.True(t, ok)
	require.NotContains(t, stack, "hunter2-secret")
	require.NotContains(t, stack, "boom")
	require.Contains(t, stack, "LogPanic")
	require.Contains(t, stack, "errors.go:")
	for _, line := range strings.Split(stack, "\n") {
		fields := strings.Fields(line)
		require.Len(t, fields, 2, line)
		require.NotContains(t, fields[1], "/")
	}
	require.Len(t, recorder.exceptions, 1)
	require.Equal(t, domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindPanic, Message: "panic"}, recorder.exceptions[0])
}

func loggedRecordMessage(record capturedRecord) string { return record.Message }

type fakeRecorder struct{ exceptions []domainanalytics.ServerError }

func (f *fakeRecorder) SignedUp(context.Context, string, domainanalytics.SignedUpProperties) {}
func (f *fakeRecorder) GroupCreated(context.Context, string, domainanalytics.GroupCreatedProperties) {
}
func (f *fakeRecorder) ExpenseAdded(context.Context, string, domainanalytics.ExpenseAddedProperties) {
}
func (f *fakeRecorder) SettleUpRecorded(context.Context, string) {}
func (f *fakeRecorder) CaptureException(_ context.Context, exception domainanalytics.ServerError) {
	f.exceptions = append(f.exceptions, exception)
}
func (f *fakeRecorder) Close(context.Context) error { return nil }

type capturedRecord struct {
	Level   slog.Level
	Message string
	Attrs   map[string]any
}

type captureHandler struct {
	mu      sync.Mutex
	records []capturedRecord
}

func newCaptureHandler() *captureHandler {
	return &captureHandler{}
}

func (h *captureHandler) Enabled(context.Context, slog.Level) bool {
	return true
}

func (h *captureHandler) Handle(_ context.Context, record slog.Record) error {
	attrs := make(map[string]any, record.NumAttrs())
	record.Attrs(func(attr slog.Attr) bool {
		attrs[attr.Key] = attr.Value.Any()
		return true
	})

	h.mu.Lock()
	defer h.mu.Unlock()
	h.records = append(h.records, capturedRecord{
		Level:   record.Level,
		Message: record.Message,
		Attrs:   attrs,
	})
	return nil
}

func (h *captureHandler) WithAttrs([]slog.Attr) slog.Handler {
	return h
}

func (h *captureHandler) WithGroup(string) slog.Handler {
	return h
}

func (h *captureHandler) Records() []capturedRecord {
	h.mu.Lock()
	defer h.mu.Unlock()
	out := make([]capturedRecord, len(h.records))
	copy(out, h.records)
	return out
}
