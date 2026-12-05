package shared

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/google/go-cmp/cmp"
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
			"error": "load user: connection refused",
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
			"error": "query failed: database unavailable",
		},
	}, records[0]))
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
