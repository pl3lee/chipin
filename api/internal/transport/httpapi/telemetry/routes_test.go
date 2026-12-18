package telemetry_test

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	domainoauth "github.com/pl3lee/chipin/api/internal/domain/oauth"
	domainsession "github.com/pl3lee/chipin/api/internal/domain/session"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	telemetrygateway "github.com/pl3lee/chipin/api/internal/gateway/telemetry"
	"github.com/pl3lee/chipin/api/internal/observability"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	telemetryapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/telemetry"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var testUserID = uuid.MustParse("0195df03-b401-7000-8000-00000000c0aa")

type recorderMock struct {
	*domainanalytics.RecorderMock
	*domainanalytics.ExtendedRecorderMock
	*domainanalytics.ClientErrorRecorderMock
}

func newRecorderMock(t *testing.T) *recorderMock {
	t.Helper()
	return &recorderMock{
		RecorderMock:            domainanalytics.NewRecorderMock(t),
		ExtendedRecorderMock:    domainanalytics.NewExtendedRecorderMock(t),
		ClientErrorRecorderMock: domainanalytics.NewClientErrorRecorderMock(t),
	}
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
	recorder := newRecorderMock(t)
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: true, TelemetryErrors: true,
	}, recorder)

	requestID := "0195df03-b401-7000-8000-00000000c0ee"
	gotRequestID := ""
	recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, testUserID.String(), domainanalytics.EventOnboardingCompleted, "ios", domainanalytics.EventProperties{}).Run(func(ctx context.Context, _ string, _ domainanalytics.Event, _ string, _ domainanalytics.EventProperties) {
		gotRequestID = observability.RequestID(ctx)
	}).Once()
	body := map[string]any{
		"platform": "ios", "event": "onboarding_completed", "request_id": requestID,
	}
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", body, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Equal(t, requestID, gotRequestID)

	forged := map[string]any{"platform": "ios", "event": "onboarding_completed", "user_id": "forged-id", "distinct_id": "also-forged"}
	var forgedBody sharedapi.ErrorModel
	resp = apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", forged, &forgedBody, sessionHeader())
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "validation failed",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, forgedBody))
}

func TestTelemetryRelayPostHogAllClientProductEvents(t *testing.T) {
	recorder := newRecorderMock(t)
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: true,
	}, recorder)
	events := []domainanalytics.Event{
		domainanalytics.EventOnboardingCompleted,
		domainanalytics.EventSettleUpStarted,
		domainanalytics.EventExpenseSubmissionFailed,
		domainanalytics.EventReceiptUploadFailed,
	}
	for _, event := range events {
		recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, testUserID.String(), event, "web", domainanalytics.EventProperties{}).Once()
	}
	for _, event := range events {
		resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": string(event)}, nil, sessionHeader())
		require.Equal(t, http.StatusNoContent, resp.StatusCode, string(event))
	}
}

func TestTelemetryRelayDropsProductEventsWhenEventsGateOff(t *testing.T) {
	recorder := newRecorderMock(t)
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: false, TelemetryErrors: true,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "settle_up_started"}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
}

func TestTelemetryRelayOperationalDiagnosticLogsWhenLogsEnabled(t *testing.T) {
	capture := captureLogs(t)
	recorder := newRecorderMock(t)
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
}

func TestTelemetryRelayOperationalDiagnosticDroppedWhenLogsOff(t *testing.T) {
	capture := captureLogs(t)
	handler := newHandler(t, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, newRecorderMock(t))
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "slow_request", "duration_ms": 1500}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	require.Empty(t, capture.messages)
}

func TestTelemetryRelayRequiresASession(t *testing.T) {
	handler := newHandler(t, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, newRecorderMock(t))
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "onboarding_completed"}, &body)
	require.Equal(t, http.StatusUnauthorized, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnauthorized,
		Title:  "Unauthorized",
		Detail: "missing credentials",
		Key:    sharedapi.ErrorKeyMissingCredentials,
	}, body))
}

func TestTelemetryRelayRefusesAnAgentToken(t *testing.T) {
	authSvc := sharedapi.NewAuthServiceMock(t)
	accessToken := domainoauth.AccessTokenPrefix + "agent-token"
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{AccessToken: accessToken}).Return(authservice.AuthenticateOutput{
		User:  domainuser.User{ID: testUserID},
		Grant: domainoauth.Grant{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000c0dd"), UserID: testUserID, Scopes: domainoauth.AllScopes()},
	}, nil)
	handler := apitest.NewHumaHandler(func(api huma.API) {
		telemetryapi.RegisterRoutes(api, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, authSvc, newRecorderMock(t))
	})
	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "onboarding_completed"}, &body, apitest.WithHeader("Authorization", "Bearer "+accessToken))
	require.Equal(t, http.StatusForbidden, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusForbidden,
		Title:  "Forbidden",
		Detail: "this needs a browser session, not an agent token",
		Key:    sharedapi.ErrorKeySessionRequired,
	}, body))
}

func TestTelemetryRelayRejectsForgedAndInvalidReports(t *testing.T) {
	validationFailed := sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "validation failed",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}
	invalidStatus := sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "status must be between 100 and 599",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}
	invalidDuration := sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "duration_ms must be between 0 and 600000",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}
	tests := []struct {
		body map[string]any
		want sharedapi.ErrorModel
	}{
		{body: map[string]any{"platform": "web", "event": "signed_up"}, want: validationFailed},
		{body: map[string]any{"platform": "web", "event": "expense_added"}, want: validationFailed},
		{body: map[string]any{"platform": "web", "event": "totally_made_up"}, want: validationFailed},
		{body: map[string]any{"platform": "windows", "event": "api_failed"}, want: validationFailed},
		{body: map[string]any{"event": "api_failed"}, want: validationFailed},
		{body: map[string]any{"platform": "web"}, want: validationFailed},
		{body: map[string]any{"platform": "web", "event": "api_failed", "status": 99}, want: invalidStatus},
		{body: map[string]any{"platform": "web", "event": "api_failed", "status": 600}, want: invalidStatus},
		{body: map[string]any{"platform": "web", "event": "slow_request", "duration_ms": -1}, want: invalidDuration},
		{body: map[string]any{"platform": "web", "event": "slow_request", "duration_ms": 600001}, want: invalidDuration},
		{body: map[string]any{"platform": "web", "event": "api_failed", "request_id": "not-a-uuid"}, want: sharedapi.ErrorModel{
			Status: http.StatusUnprocessableEntity,
			Title:  "Unprocessable Entity",
			Detail: "request_id must be a UUID",
			Key:    sharedapi.ErrorKeyInvalidRequest,
		}},
	}
	for _, test := range tests {
		recorder := newRecorderMock(t)
		handler := newHandler(t, config.Config{
			TelemetryProvider: "posthog", TelemetryEvents: true, TelemetryErrors: true, TelemetryLogs: true,
		}, recorder)
		var body sharedapi.ErrorModel
		resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", test.body, &body, sessionHeader())
		require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode, "%v", test.body)
		require.Empty(t, cmp.Diff(test.want, body), "%v", test.body)
	}
}

func TestTelemetryRelayRejectsOversizedBodies(t *testing.T) {
	handler := newHandler(t, config.Config{TelemetryProvider: "posthog", TelemetryEvents: true}, newRecorderMock(t))
	payload := `{"platform":"web","event":"onboarding_completed","padding":"` + strings.Repeat("x", 8192) + `"}`
	resp := apitest.DoRaw(t, handler, http.MethodPost, "/v1/telemetry", strings.NewReader(payload), sessionHeader())
	raw, err := io.ReadAll(resp.Body)
	require.NoError(t, err)
	require.NoError(t, resp.Body.Close())
	require.Equal(t, http.StatusRequestEntityTooLarge, resp.StatusCode)
	var body sharedapi.ErrorModel
	require.NoError(t, json.Unmarshal(raw, &body))
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusRequestEntityTooLarge,
		Title:  "Request Entity Too Large",
		Detail: "request body is too large limit=4096 bytes",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestTelemetryRelayDropsUnexpectedErrorForPostHog(t *testing.T) {
	capture := captureLogs(t)
	downstream := newRecorderMock(t)
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "posthog", Events: true, Errors: true, PostHog: downstream,
	})
	handler := newHandler(t, config.Config{
		TelemetryProvider: "posthog", TelemetryEvents: true, TelemetryErrors: true, TelemetryLogs: true,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "unexpected_error", "status": 500}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	for _, message := range capture.messages {
		require.NotContains(t, message, "unexpected_error")
	}
}

func TestTelemetryRelayLimitsVolumePerPerson(t *testing.T) {
	capture := captureLogs(t)
	handler := newHandler(t, config.Config{TelemetryLogs: true}, newRecorderMock(t))
	for i := 0; i < 130; i++ {
		resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "api_failed"}, nil, sessionHeader())
		require.Equal(t, http.StatusNoContent, resp.StatusCode)
	}
	require.Len(t, capture.messages, 120)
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
	recorder := newRecorderMock(t)
	recorder.ClientErrorRecorderMock.EXPECT().ReportClientError(mock.Anything, domainanalytics.ClientError{DistinctID: testUserID.String(), Platform: "web"}).Once()
	handler := newHandler(t, config.Config{
		TelemetryProvider: "otlp", TelemetryErrors: true, TelemetryLogs: true,
	}, recorder)
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/telemetry", map[string]any{"platform": "web", "event": "unexpected_error"}, nil, sessionHeader())
	require.Equal(t, http.StatusNoContent, resp.StatusCode)
	for _, message := range capture.messages {
		require.NotEqual(t, "client diagnostic", message)
	}
}
