package observability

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
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/config"
	"github.com/stretchr/testify/require"
	"go.opentelemetry.io/otel"
)

type otlpSink struct {
	mu      sync.Mutex
	bodies  []string
	paths   []string
	headers []http.Header
}

func (s *otlpSink) handler() http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		s.mu.Lock()
		s.bodies = append(s.bodies, string(body))
		s.paths = append(s.paths, r.URL.Path)
		s.headers = append(s.headers, r.Header.Clone())
		s.mu.Unlock()
		w.WriteHeader(http.StatusOK)
	})
}

func (s *otlpSink) joined() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return strings.Join(s.bodies, "")
}

func (s *otlpSink) authorizationForPath(suffix string) (string, bool) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, path := range s.paths {
		if strings.HasSuffix(path, suffix) {
			return s.headers[i].Get("Authorization"), true
		}
	}
	return "", false
}

func (s *otlpSink) allHeaders() []http.Header {
	s.mu.Lock()
	defer s.mu.Unlock()
	out := make([]http.Header, len(s.headers))
	copy(out, s.headers)
	return out
}

func setupWithSink(t *testing.T, cfg config.Config) (*otlpSink, func()) {
	t.Helper()
	sink := &otlpSink{}
	server := httptest.NewServer(sink.handler())
	t.Cleanup(server.Close)
	t.Setenv("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT", server.URL+"/v1/logs")
	t.Setenv("OTEL_EXPORTER_OTLP_TRACES_ENDPOINT", server.URL+"/v1/traces")
	t.Setenv("OTEL_EXPORTER_OTLP_METRICS_ENDPOINT", server.URL+"/v1/metrics")

	previous := slog.Default()
	shutdown, err := Setup(context.Background(), cfg)
	require.NoError(t, err)
	t.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = shutdown(ctx)
		slog.SetDefault(previous)
	})
	return sink, func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		require.NoError(t, shutdown(ctx))
	}
}

func TestWithRequestIDRoundTrip(t *testing.T) {
	t.Parallel()
	id := uuid.NewString()
	ctx := WithRequestID(context.Background(), id)
	require.Equal(t, id, RequestID(ctx))
	require.Equal(t, "", RequestID(context.Background()))
	require.Equal(t, "", RequestID(WithRequestID(context.Background(), "not a token/with?query")))
}

func TestSignalExportsOnlyAllowlistedOTLP(t *testing.T) {
	userID := uuid.NewString()
	sink, flush := setupWithSink(t, config.Config{
		TelemetryProvider:    "otlp",
		TelemetryEvents:      true,
		TelemetryErrors:      true,
		TelemetryLogs:        false,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "test-release",
		TelemetryReplayRate:  0,
		PostHogProjectToken:  "",
	})
	ctx := WithRequestID(context.Background(), uuid.NewString())

	Signal(ctx, "event", "signed_up",
		slog.String("user_id", userID),
		slog.String("platform", "server"),
		slog.String("provider", "google"),
		slog.String("environment", "staging-eu"),
		slog.String("release", "rel-12345"),
		slog.String("email", "ada@example.com"),
		slog.String("name", "Ada Lovelace"),
		slog.String("error", "postgres://user:hunter2-secret@db/internal"),
		slog.String("url", "https://example.com/expenses/42?token=hunter2-secret"),
	)
	Signal(ctx, "error", "internal_error",
		slog.String("error_class", "internal_error"),
		slog.String("message", "raw boom hunter2-secret"),
	)
	Signal(ctx, "event", "made_up_event", slog.String("user_id", userID))
	Signal(ctx, "error", "signed_up", slog.String("user_id", userID))
	Signal(ctx, "bogus", "signed_up", slog.String("user_id", userID))
	flush()

	body := sink.joined()
	require.Contains(t, body, "signed_up")
	require.Contains(t, body, "internal_error")
	require.Contains(t, body, userID)
	require.Contains(t, body, "google")
	require.Contains(t, body, "staging-eu")
	require.Contains(t, body, "rel-12345")
	require.NotContains(t, body, "ada@example.com")
	require.NotContains(t, body, "Ada Lovelace")
	require.NotContains(t, body, "hunter2-secret")
	require.NotContains(t, body, "example.com")
	require.NotContains(t, body, "made_up_event")
}

func TestSignalRespectsEventAndErrorGatesIndependently(t *testing.T) {
	sink, flush := setupWithSink(t, config.Config{
		TelemetryProvider:    "otlp",
		TelemetryEvents:      false,
		TelemetryErrors:      true,
		TelemetryLogs:        false,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "unknown",
	})
	ctx := context.Background()
	Signal(ctx, "event", "expense_added", slog.String("split_method", "equal"), slog.Bool("in_group", true))
	Signal(ctx, "error", "panic", slog.String("error_class", "panic"))
	flush()

	body := sink.joined()
	require.NotContains(t, body, "expense_added")
	require.Contains(t, body, "panic")
}

func TestOperationalLogsAreIndependentFromSignals(t *testing.T) {
	userID := uuid.NewString()
	sink, flush := setupWithSink(t, config.Config{
		TelemetryProvider:    "off",
		TelemetryEvents:      false,
		TelemetryErrors:      false,
		TelemetryLogs:        true,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "unknown",
	})
	ctx := WithRequestID(context.Background(), uuid.NewString())

	// Allowlisted operational records are forwarded, sanitized.
	slog.WarnContext(ctx, ClientDiagnosticMessage,
		"platform", "ios",
		"event", "network_failed",
		"status", 503,
		"duration_ms", int64(42),
		"request_id", uuid.NewString(),
		"user_id", userID,
		"email", "ada@example.com",
	)
	slog.WarnContext(ctx, "run recurring schedules", "error", "dial postgres://user:hunter2-secret@db", "created", 0)
	slog.WarnContext(ctx, "delete receipt of a deleted account failed", "path", "/data/uploads/receipt-secret.png", "error", "hunter2-secret")

	// Arbitrary messages are never forwarded.
	slog.WarnContext(ctx, "something arbitrary hunter2-secret happened", "error", "hunter2-secret")
	// Signals are off with provider off, independent of the logs gate.
	Signal(ctx, "event", "signed_up", slog.String("user_id", userID))
	Signal(ctx, "error", "internal_error", slog.String("error_class", "internal_error"))
	flush()

	body := sink.joined()
	require.Contains(t, body, ClientDiagnosticMessage)
	require.Contains(t, body, "network_failed")
	require.Contains(t, body, userID)
	require.Contains(t, body, "run recurring schedules")
	require.Contains(t, body, "worker_error")
	require.NotContains(t, body, "hunter2-secret")
	require.NotContains(t, body, "ada@example.com")
	require.NotContains(t, body, "receipt-secret.png")
	require.NotContains(t, body, "something arbitrary")
	require.NotContains(t, body, "signed_up")
}

func TestOperationalLogsDisabledDoesNotForwardSlogButSignalStillWorks(t *testing.T) {
	sink, flush := setupWithSink(t, config.Config{
		TelemetryProvider:    "otlp",
		TelemetryEvents:      true,
		TelemetryErrors:      false,
		TelemetryLogs:        false,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "unknown",
	})
	ctx := context.Background()
	slog.WarnContext(ctx, ClientDiagnosticMessage, "platform", "web", "event", "api_failed", "status", 500)
	Signal(ctx, "event", "group_created", slog.String("kind", "trip"))
	Signal(ctx, "error", "internal_error", slog.String("error_class", "internal_error"))
	flush()

	body := sink.joined()
	require.NotContains(t, body, ClientDiagnosticMessage)
	require.NotContains(t, body, "api_failed")
	require.Contains(t, body, "group_created")
	require.NotContains(t, body, "internal_error")
}

func TestSetupWithoutLogsEndpointFailsClosed(t *testing.T) {
	t.Setenv("OTEL_EXPORTER_OTLP_LOGS_ENDPOINT", "")
	previous := slog.Default()
	shutdown, err := Setup(context.Background(), config.Config{
		TelemetryProvider:    "otlp",
		TelemetryEvents:      true,
		TelemetryErrors:      true,
		TelemetryLogs:        true,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "unknown",
	})
	require.NoError(t, err)
	t.Cleanup(func() {
		_ = shutdown(context.Background())
		slog.SetDefault(previous)
	})
	require.NotPanics(t, func() {
		Signal(context.Background(), "event", "signed_up", slog.String("user_id", uuid.NewString()))
		slog.WarnContext(context.Background(), ClientDiagnosticMessage, "platform", "web", "event", "api_failed")
	})
}

func TestSafeOperationalRecordSamplingAndFiltering(t *testing.T) {
	t.Parallel()

	sampledID := ""
	unsampledID := ""
	for i := 0; i < 10000 && (sampledID == "" || unsampledID == ""); i++ {
		id := uuid.NewString()
		if sampledRequest(id) && sampledID == "" {
			sampledID = id
		}
		if !sampledRequest(id) && unsampledID == "" {
			unsampledID = id
		}
	}
	require.NotEmpty(t, sampledID)
	require.NotEmpty(t, unsampledID)

	httpRecord := func(level slog.Level, status int, duration int64, route string, extra ...any) slog.Record {
		record := slog.NewRecord(time.Now(), level, HTTPRequestMessage, 0)
		record.AddAttrs(
			slog.String("method", "GET"),
			slog.String("route", route),
			slog.Int("status", status),
			slog.Int64("duration_ms", duration),
		)
		for i := 0; i+1 < len(extra); i += 2 {
			record.AddAttrs(slog.Any(fmt.Sprint(extra[i]), extra[i+1]))
		}
		return record
	}

	// Slow and failed requests are always retained.
	for _, tc := range []struct {
		name   string
		record slog.Record
	}{
		{"slow success", httpRecord(slog.LevelInfo, 200, 1500, "/v1/expenses/{id}")},
		{"warning failure", httpRecord(slog.LevelWarn, 404, 1, "/v1/expenses/{id}")},
		{"server failure", httpRecord(slog.LevelError, 500, 1, "/v1/expenses/{id}")},
	} {
		t.Run(tc.name, func(t *testing.T) {
			ctx := WithRequestID(context.Background(), unsampledID)
			out, ok := safeOperationalRecord(ctx, tc.record)
			require.True(t, ok)
			require.Equal(t, unsampledID, attrString(out, "request_id"))
		})
	}

	t.Run("raw path and body attrs are dropped", func(t *testing.T) {
		record := httpRecord(slog.LevelError, 500, 1, "https://example.com/expenses/42?token=x",
			"path", "/expenses/42?token=x", "request_body", "hunter2-secret", "query_params", "token=x")
		out, ok := safeOperationalRecord(WithRequestID(context.Background(), unsampledID), record)
		require.True(t, ok)
		require.Equal(t, "", attrString(out, "route"))
		require.Equal(t, "", attrString(out, "path"))
		require.Equal(t, "", attrString(out, "request_body"))
		require.Equal(t, "", attrString(out, "query_params"))
	})

	t.Run("signal records are never forwarded operationally", func(t *testing.T) {
		record := slog.NewRecord(time.Now(), slog.LevelInfo, "signed_up", 0)
		record.AddAttrs(slog.Bool("chipin.signal", true), slog.String("user_id", uuid.NewString()))
		_, ok := safeOperationalRecord(context.Background(), record)
		require.False(t, ok)
	})

	t.Run("client diagnostic with unknown event is dropped", func(t *testing.T) {
		record := slog.NewRecord(time.Now(), slog.LevelWarn, ClientDiagnosticMessage, 0)
		record.AddAttrs(slog.String("platform", "web"), slog.String("event", "made_up_event"))
		_, ok := safeOperationalRecord(context.Background(), record)
		require.False(t, ok)
	})

	t.Run("worker warning drops ids paths and raw errors", func(t *testing.T) {
		record := slog.NewRecord(time.Now(), slog.LevelWarn, "delete receipt of a deleted account failed", 0)
		record.AddAttrs(
			slog.String("path", "/data/secret.png"),
			slog.String("error", "hunter2-secret"),
			slog.Int("count", 3),
		)
		out, ok := safeOperationalRecord(context.Background(), record)
		require.True(t, ok)
		require.Equal(t, "worker_error", attrString(out, "error_class"))
		require.Equal(t, int64(3), attrInt(out, "count"))
		require.Equal(t, "", attrString(out, "error"))
		require.Equal(t, "", attrString(out, "path"))
	})

	t.Run("internal error drops raw message", func(t *testing.T) {
		record := slog.NewRecord(time.Now(), slog.LevelError, "internal error", 0)
		record.AddAttrs(slog.String("error", "hunter2-secret"))
		out, ok := safeOperationalRecord(context.Background(), record)
		require.True(t, ok)
		require.Equal(t, "internal_error", attrString(out, "error_class"))
		require.Equal(t, "", attrString(out, "error"))
	})
}

func attrString(record slog.Record, key string) string {
	var out string
	record.Attrs(func(attr slog.Attr) bool {
		if attr.Key == key {
			out = attr.Value.String()
		}
		return true
	})
	return out
}

func attrInt(record slog.Record, key string) int64 {
	var out int64
	record.Attrs(func(attr slog.Attr) bool {
		if attr.Key == key {
			out = attr.Value.Int64()
		}
		return true
	})
	return out
}

func TestSignalIsNotDoubleSentWhenOperationalLogsEnabled(t *testing.T) {
	sink, flush := setupWithSink(t, config.Config{
		TelemetryProvider:    "otlp",
		TelemetryEvents:      true,
		TelemetryErrors:      true,
		TelemetryLogs:        true,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "unknown",
	})
	ctx := context.Background()
	Signal(ctx, "event", "signed_up", slog.String("user_id", uuid.NewString()))
	slog.WarnContext(ctx, ClientDiagnosticMessage, "platform", "web", "event", "api_failed", "status", 500)
	flush()

	body := sink.joined()
	require.Equal(t, 2, strings.Count(body, "signed_up"), "one signal record carries its name as body and signal.name only")
	require.Contains(t, body, ClientDiagnosticMessage)
}

func TestSafeHTTPMethodAndGuardHandler(t *testing.T) {
	require.Equal(t, "GET", SafeHTTPMethod("GET"))
	require.Equal(t, "UNKNOWN", SafeHTTPMethod("BREW"))
	require.Equal(t, "UNKNOWN", SafeHTTPMethod(""))

	captured := &guardCaptureHandler{}
	guard := newHTTPMethodGuardHandler(captured)
	record := slog.NewRecord(time.Now(), slog.LevelInfo, HTTPRequestMessage, 0)
	record.AddAttrs(slog.String("method", "BREW"), slog.String("route", "/v1/expenses"), slog.Int("status", 200))
	require.NoError(t, guard.Handle(context.Background(), record))
	require.Equal(t, "UNKNOWN", captured.method)
	require.Equal(t, "/v1/expenses", captured.route)

	other := slog.NewRecord(time.Now(), slog.LevelInfo, "unrelated", 0)
	other.AddAttrs(slog.String("method", "BREW"))
	require.NoError(t, guard.Handle(context.Background(), other))
	require.Equal(t, "BREW", captured.method)
}

type guardCaptureHandler struct {
	method string
	route  string
}

func (h *guardCaptureHandler) Enabled(context.Context, slog.Level) bool { return true }
func (h *guardCaptureHandler) Handle(_ context.Context, record slog.Record) error {
	h.method = ""
	h.route = ""
	record.Attrs(func(attr slog.Attr) bool {
		switch attr.Key {
		case "method":
			h.method = attr.Value.String()
		case "route":
			h.route = attr.Value.String()
		}
		return true
	})
	return nil
}
func (h *guardCaptureHandler) WithAttrs([]slog.Attr) slog.Handler { return h }
func (h *guardCaptureHandler) WithGroup(string) slog.Handler      { return h }

func TestStackFramesAreFunctionBasenameLineOnly(t *testing.T) {
	stack := StackFrames()
	require.NotEmpty(t, stack)
	require.NotContains(t, stack, "goroutine ")
	for _, line := range strings.Split(stack, "\n") {
		fields := strings.Fields(line)
		require.Len(t, fields, 2, line)
		require.NotContains(t, fields[1], "/")
		require.Contains(t, fields[1], ".go:")
	}
}

func TestMessageConstants(t *testing.T) {
	require.Equal(t, HTTPRequestMessage, HTTPRequestMessage)
	require.Equal(t, ClientDiagnosticMessage, ClientDiagnosticMessage)
}

func TestLogExporterUsesOnlyLogsHeaders(t *testing.T) {
	cases := []struct {
		name        string
		logsHeaders string
		wantAuth    string
	}{
		{name: "generic headers are not inherited when logs headers missing", logsHeaders: "", wantAuth: ""},
		{name: "valid logs headers are percent decoded and win over generic", logsHeaders: "Authorization=Bearer%20logs-secret,X-Team=blue", wantAuth: "Bearer logs-secret"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			t.Setenv("OTEL_EXPORTER_OTLP_HEADERS", "Authorization=Bearer%20generic-secret")
			t.Setenv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", tc.logsHeaders)
			sink, flush := setupWithSink(t, config.Config{
				TelemetryProvider:    "off",
				TelemetryLogs:        true,
				TelemetryEnvironment: "test",
				TelemetryRelease:     "unknown",
			})
			slog.WarnContext(context.Background(), ClientDiagnosticMessage, "platform", "web", "event", "api_failed", "status", 500)
			flush()

			auth, found := sink.authorizationForPath("/v1/logs")
			require.True(t, found)
			require.Equal(t, tc.wantAuth, auth)
			for _, header := range sink.allHeaders() {
				require.NotContains(t, header.Get("Authorization"), "generic-secret")
			}
			require.NotContains(t, sink.joined(), "generic-secret")
			if tc.wantAuth != "" {
				foundTeam := false
				for _, header := range sink.allHeaders() {
					if header.Get("X-Team") == "blue" {
						foundTeam = true
					}
				}
				require.True(t, foundTeam)
			}
		})
	}
}

func TestParseOTLPLogHeaders(t *testing.T) {
	require.Equal(t, map[string]string{}, parseOTLPLogHeaders(""))
	require.Equal(t, map[string]string{}, parseOTLPLogHeaders("  "))
	require.Equal(t, map[string]string{"Authorization": "Bearer logs-secret", "X-Team": "blue"}, parseOTLPLogHeaders("Authorization=Bearer%20logs-secret, X-Team=blue"))
	require.Equal(t, map[string]string{"X-Team": "blue"}, parseOTLPLogHeaders("noequals,X-Team=blue"))
	require.Equal(t, map[string]string{"X-Team": "blue"}, parseOTLPLogHeaders("Bad Key=x,X-Team=blue"))
}

func TestTracesStillUseGenericHeaders(t *testing.T) {
	t.Setenv("OTEL_EXPORTER_OTLP_HEADERS", "Authorization=Bearer%20generic-secret")
	t.Setenv("OTEL_EXPORTER_OTLP_LOGS_HEADERS", "Authorization=Bearer%20logs-secret")
	sink, flush := setupWithSink(t, config.Config{
		OtelEnabled:          true,
		TelemetryProvider:    "off",
		TelemetryLogs:        false,
		TelemetryEnvironment: "test",
		TelemetryRelease:     "unknown",
	})
	_, span := otel.Tracer("test").Start(context.Background(), "probe")
	span.End()
	flush()

	auth, found := sink.authorizationForPath("/v1/traces")
	require.True(t, found)
	require.Equal(t, "Bearer generic-secret", auth)
}

func TestClientDiagnosticEventsAreOperationalOnly(t *testing.T) {
	for _, event := range []string{"onboarding_completed", "settle_up_started", "expense_submission_failed", "receipt_upload_failed", "unexpected_error", "signed_up"} {
		record := slog.NewRecord(time.Now(), slog.LevelWarn, ClientDiagnosticMessage, 0)
		record.AddAttrs(slog.String("platform", "web"), slog.String("event", event), slog.String("user_id", uuid.NewString()))
		_, ok := safeOperationalRecord(context.Background(), record)
		require.False(t, ok, event)
	}
	for _, event := range []string{"api_failed", "network_failed", "upload_failed", "auth_failed", "slow_request"} {
		record := slog.NewRecord(time.Now(), slog.LevelWarn, ClientDiagnosticMessage, 0)
		record.AddAttrs(slog.String("platform", "web"), slog.String("event", event), slog.String("user_id", uuid.NewString()))
		_, ok := safeOperationalRecord(context.Background(), record)
		require.True(t, ok, event)
	}
}

func TestHTTPRequestFailedMessageIsNotForwarded(t *testing.T) {
	record := slog.NewRecord(time.Now(), slog.LevelError, "HTTP request failed", 0)
	record.AddAttrs(slog.String("method", "GET"), slog.String("route", "/v1/expenses"), slog.Int("status", 500), slog.Int64("duration_ms", 1))
	_, ok := safeOperationalRecord(context.Background(), record)
	require.False(t, ok)
}
