package telemetry_test

import (
	"context"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/danielgtaylor/huma/v2/adapters/humachi"
	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/api/apitest"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	telemetryapi "github.com/pl3lee/chipin/api/internal/api/telemetry"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	telemetrygateway "github.com/pl3lee/chipin/api/internal/gateway/telemetry"
	"github.com/pl3lee/chipin/api/internal/observability"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var testUserID = uuid.MustParse("0195df03-b401-7000-8000-00000000c0aa")

type recordedEvent struct {
	DistinctID string
	Event      domainanalytics.Event
	Platform   string
	RequestID  string
}

type fakeRecorder struct {
	domainanalytics.Noop
	events       []recordedEvent
	clientErrors []domainanalytics.ClientError
}

func (r *fakeRecorder) RecordEvent(ctx context.Context, distinctID string, event domainanalytics.Event, platform string, _ domainanalytics.EventProperties) {
	r.events = append(r.events, recordedEvent{DistinctID: distinctID, Event: event, Platform: platform, RequestID: observability.RequestID(ctx)})
}

func (r *fakeRecorder) ReportClientError(_ context.Context, report domainanalytics.ClientError) {
	r.clientErrors = append(r.clientErrors, report)
}

type capturedSignal struct {
	kind  string
	name  string
	attrs map[string]string
}

type signalSink struct {
	signals []capturedSignal
}

func (s *signalSink) signal(_ context.Context, kind string, name string, attrs ...slog.Attr) {
	captured := capturedSignal{kind: kind, name: name, attrs: map[string]string{}}
	for _, attr := range attrs {
		captured.attrs[attr.Key] = attr.Value.String()
	}
	s.signals = append(s.signals, captured)
}

type logCapture struct {
	messages []string
	attrs    []map[string]any
}

type captureHandler struct {
	capture *logCapture
}

func (h captureHandler) Enabled(context.Context, slog.Level) bool { return true }
func (h captureHandler) Handle(_ context.Context, record slog.Record) error {
	attrs := map[string]any{}
	record.Attrs(func(attr slog.Attr) bool {
		attrs[attr.Key] = attr.Value.Any()
		return true
	})
	h.capture.messages = append(h.capture.messages, record.Message)
	h.capture.attrs = append(h.capture.attrs, attrs)
	return nil
}
func (h captureHandler) WithAttrs([]slog.Attr) slog.Handler { return h }
func (h captureHandler) WithGroup(string) slog.Handler      { return h }

func captureLogs(t *testing.T) *logCapture {
	t.Helper()
	capture := &logCapture{}
	previous := slog.Default()
	slog.SetDefault(slog.New(captureHandler{capture: capture}))
	t.Cleanup(func() { slog.SetDefault(previous) })
	return capture
}

func sessionAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()
	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "session-token"}).Return(authservice.AuthenticateOutput{
		User:    domainuser.User{ID: testUserID},
		Session: domainsession.Session{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c0bb"), UserID: testUserID},
	}, nil).Maybe()
	return authSvc
}

func newHandler(t *testing.T, cfg config.Config, recorder domainanalytics.Recorder) http.Handler {
	t.Helper()
	return apitest.NewHumaHandler(func(api huma.API) {
		telemetryapi.RegisterRoutes(api, cfg, sessionAuth(t), recorder)
	})
}

func sessionHeader() apitest.RequestOption {
	return apitest.WithHeader("Authorization", "Bearer session-token")
}

func TestTelemetryRelayPostHogProductEventUsesSessionPrincipal(t *testing.T) {
	recorder := &fakeRecorder{}
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: true, TelemetryErrors: true,
	}, recorder)

	requestID := "0195df03-b401-7000-8000-00000000c0ee"
	body := map[string]any{
		"platform": "ios", "event": "onboarding_completed", "request_id": requestID,
	}
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", body, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Equal(t, []recordedEvent{{DistinctID: testUserID.String(), Event: domainanalytics.Event("onboarding_completed"), Platform: "ios", RequestID: requestID}}, recorder.events)

	forged := map[string]any{"platform": "ios", "event": "onboarding_completed", "user_id": "forged-id", "distinct_id": "also-forged"}
	resp = apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", forged, nil, sessionHeader())
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Len(t, recorder.events, 1)
}

func TestTelemetryRelayPostHogAllClientProductEvents(t *testing.T) {
	recorder := &fakeRecorder{}
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: true,
	}, recorder)
	for _, event := range []string{"onboarding_completed", "settle_up_started", "expense_submission_failed", "receipt_upload_failed"} {
		resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": event}, nil, sessionHeader())
		require.Equal(t, http.StatusNoContent, resp.StatusCode, event)
	}
	require.Len(t, recorder.events, 4)
}

func TestTelemetryRelayDropsProductEventsWhenEventsGateOff(t *testing.T) {
	recorder := &fakeRecorder{}
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: false, TelemetryErrors: true,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "settle_up_started"}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Empty(t, recorder.events)
}

func TestTelemetryRelayOperationalDiagnosticLogsWhenLogsEnabled(t *testing.T) {
	capture := captureLogs(t)
	recorder := &fakeRecorder{}
	handler := newHandler(t, config.Config{
		TelemetryProvider: "off", TelemetryLogs: true,
	}, recorder)
	requestID := "0195df03-b401-7000-8000-00000000c0cc"
	body := map[string]any{
		"platform": "android", "event": "api_failed", "status": 500, "duration_ms": 42, "request_id": requestID,
	}
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", body, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Equal(t, []string{"client diagnostic"}, capture.messages)
	attrs := capture.attrs[0]
	require.Equal(t, "android", attrs["platform"])
	require.Equal(t, "api_failed", attrs["event"])
	require.Equal(t, int64(500), attrs["status"])
	require.Equal(t, int64(42), attrs["duration_ms"])
	require.Equal(t, requestID, attrs["request_id"])
	require.Equal(t, testUserID.String(), attrs["user_id"])
	require.Empty(t, recorder.events)
}

func TestTelemetryRelayOperationalDiagnosticDroppedWhenLogsOff(t *testing.T) {
	capture := captureLogs(t)
	handler := newHandler(t, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, &fakeRecorder{})
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "slow_request", "duration_ms": 1500}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Empty(t, capture.messages)
}

func TestTelemetryRelayRequiresASession(t *testing.T) {
	handler := newHandler(t, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, &fakeRecorder{})
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "onboarding_completed"}, nil)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
}

func TestTelemetryRelayRefusesAnAgentToken(t *testing.T) {
	authSvc := sharedapi.NewAuthServiceMock(t)
	accessToken := domainoauth.AccessTokenPrefix + "agent-token"
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: accessToken}).Return(authservice.AuthenticateOutput{
		User:  domainuser.User{ID: testUserID},
		Grant: domainoauth.Grant{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c0dd"), UserID: testUserID, Scopes: domainoauth.AllScopes()},
	}, nil)
	handler := apitest.NewHumaHandler(func(api huma.API) {
		telemetryapi.RegisterRoutes(api, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, authSvc, &fakeRecorder{})
	})
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "onboarding_completed"}, nil, apitest.WithHeader("Authorization", "Bearer "+accessToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
}

func TestTelemetryRelayRejectsForgedAndInvalidReports(t *testing.T) {
	bodies := []map[string]any{
		{"platform": "web", "event": "signed_up"},
		{"platform": "web", "event": "expense_added"},
		{"platform": "web", "event": "totally_made_up"},
		{"platform": "windows", "event": "api_failed"},
		{"event": "api_failed"},
		{"platform": "web"},
		{"platform": "web", "event": "api_failed", "status": 99},
		{"platform": "web", "event": "api_failed", "status": 600},
		{"platform": "web", "event": "slow_request", "duration_ms": -1},
		{"platform": "web", "event": "slow_request", "duration_ms": 600001},
		{"platform": "web", "event": "api_failed", "request_id": "not-a-uuid"},
	}
	for _, body := range bodies {
		recorder := &fakeRecorder{}
		handler := newHandler(t, config.Config{
			TelemetryProvider: "posthog", TelemetryEvents: true, TelemetryErrors: true, TelemetryLogs: true,
		}, recorder)
		resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", body, nil, sessionHeader())
		require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode, "%v", body)
		require.Empty(t, recorder.events, "%v", body)
	}
}

func TestTelemetryRelayRejectsOversizedBodies(t *testing.T) {
	handler := newHandler(t, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, &fakeRecorder{})
	payload := `{"platform":"web","event":"onboarding_completed","padding":"` + strings.Repeat("x", 8192) + `"}`
	resp := apitest.DoRaw(t, handler, http.MethodPost, "/v1/telemetry", strings.NewReader(payload), sessionHeader())
	require.Equal(t, http.StatusRequestEntityTooLarge, resp.StatusCode)
}

func TestTelemetryRelayDropsUnexpectedErrorForPostHog(t *testing.T) {
	capture := captureLogs(t)
	downstream := &fakeRecorder{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "posthog", Events: true, Errors: true, PostHog: downstream,
	})
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: true, TelemetryErrors: true, TelemetryLogs: true,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "unexpected_error", "status": 500}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Empty(t, downstream.events)
	require.Empty(t, downstream.clientErrors)
	for _, message := range capture.messages {
		require.NotContains(t, message, "unexpected_error")
	}
}

func TestTelemetryRelayLimitsVolumePerPerson(t *testing.T) {
	capture := captureLogs(t)
	handler := newHandler(t, config.Config{TelemetryLogs: true}, &fakeRecorder{})
	for i := 0; i < 130; i++ {
		resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "api_failed"}, nil, sessionHeader())
		require.Equal(t, http.StatusNoContent, resp.StatusCode)
	}
	require.Len(t, capture.messages, 120)
}

func TestTelemetryRelayOperationIDForClients(t *testing.T) {
	api := humachi.New(chi.NewRouter(), huma.DefaultConfig("ChipIn API", "0.1.0"))
	telemetryapi.RegisterRoutes(api, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, sessionAuth(t), &fakeRecorder{})
	operation := api.OpenAPI().Paths["/v1/telemetry"].Post
	require.NotNil(t, operation)
	require.Equal(t, "postV1Telemetry", operation.OperationID)
	schema := api.OpenAPI().Components.Schemas.Map()["ReportBody"]
	require.NotNil(t, schema)
	require.Equal(t, []any{"web", "web_server", "ios", "android"}, schema.Properties["platform"].Enum)
	require.Equal(t, []any{"api_failed", "network_failed", "upload_failed", "auth_failed", "slow_request", "unexpected_error", "onboarding_completed", "settle_up_started", "expense_submission_failed", "receipt_upload_failed"}, schema.Properties["event"].Enum)
}

func TestTelemetryRelayOTLPProductEventSignalsThroughGateway(t *testing.T) {
	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "otlp", Events: true, Errors: true, Signal: sink.signal,
	})
	handler := newHandler(t, config.Config{
		TelemetryProvider: "otlp", TelemetryEvents: true, TelemetryErrors: true,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "ios", "event": "onboarding_completed"}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Len(t, sink.signals, 1)
	require.Equal(t, "event", sink.signals[0].kind)
	require.Equal(t, "onboarding_completed", sink.signals[0].name)
	require.Equal(t, testUserID.String(), sink.signals[0].attrs["user_id"])
	require.Equal(t, "ios", sink.signals[0].attrs["platform"])
}

func TestTelemetryRelayOTLPUnexpectedErrorSignalsThroughGateway(t *testing.T) {
	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "otlp", Events: true, Errors: true, Signal: sink.signal,
	})
	handler := newHandler(t, config.Config{
		TelemetryProvider: "otlp", TelemetryEvents: true, TelemetryErrors: true,
	}, recorder)
	body := map[string]any{"platform": "android", "event": "unexpected_error", "status": 500, "duration_ms": 42}
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", body, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Len(t, sink.signals, 1)
	require.Equal(t, "error", sink.signals[0].kind)
	require.Equal(t, "unexpected_error", sink.signals[0].name)
	require.Equal(t, testUserID.String(), sink.signals[0].attrs["user_id"])
	require.Equal(t, "android", sink.signals[0].attrs["platform"])
	require.Equal(t, "500", sink.signals[0].attrs["status"])
	require.Equal(t, "42", sink.signals[0].attrs["duration_ms"])
}

func TestTelemetryRelayUnexpectedErrorDroppedWhenErrorsGateOff(t *testing.T) {
	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "otlp", Events: true, Errors: true, Signal: sink.signal,
	})
	handler := newHandler(t, config.Config{
		TelemetryProvider: "otlp", TelemetryEvents: true, TelemetryErrors: false,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "unexpected_error"}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Empty(t, sink.signals)
}

func TestTelemetryRelayOTLPUnexpectedErrorIsNotAnOperationalLog(t *testing.T) {
	capture := captureLogs(t)
	handler := newHandler(t, config.Config{
		TelemetryProvider: "otlp", TelemetryErrors: true, TelemetryLogs: true,
	}, &fakeRecorder{})
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "unexpected_error"}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	for _, message := range capture.messages {
		require.NotEqual(t, "client diagnostic", message)
	}
}
