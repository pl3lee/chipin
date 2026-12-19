package telemetry

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/observability"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

const (
	maxTelemetryBodyBytes   = 4096
	maxReportsPerWindow     = 120
	reportWindow            = time.Minute
	maxReportDurationMillis = 600000
)

var telemetryPlatforms = []string{"web", "web_server", "ios", "android"}

var platformSet = stringSet(telemetryPlatforms)

var operationalEvents = []string{"api_failed", "network_failed", "upload_failed", "auth_failed", "slow_request"}

var operationalEventSet = stringSet(operationalEvents)

// clientProductEvents are the only product events a client may report through
// the relay. Server-only events are never accepted here.
var clientProductEvents = []domainanalytics.Event{
	domainanalytics.EventOnboardingCompleted,
	domainanalytics.EventSettleUpStarted,
	domainanalytics.EventExpenseSubmissionFailed,
	domainanalytics.EventReceiptUploadFailed,
}

type ReportBody struct {
	Platform   string  `json:"platform" enum:"web,web_server,ios,android"`
	Event      string  `json:"event" enum:"api_failed,network_failed,upload_failed,auth_failed,slow_request,unexpected_error,onboarding_completed,settle_up_started,expense_submission_failed,receipt_upload_failed"`
	Status     *int    `json:"status,omitempty"`
	DurationMs *int64  `json:"duration_ms,omitempty"`
	RequestID  *string `json:"request_id,omitempty"`
}

type ReportInput struct {
	Authorization string `header:"Authorization"`
	Body          ReportBody
}

type ReportOutput struct{}

type Handler struct {
	authService sharedapi.AuthService
	recorder    domainanalytics.Recorder
	config      config.Config
	limiter     *rateLimiter
}

func RegisterRoutes(api huma.API, cfg config.Config, authService sharedapi.AuthService, recorder domainanalytics.Recorder) {
	if recorder == nil {
		recorder = domainanalytics.Noop{}
	}
	h := Handler{
		authService: authService,
		recorder:    recorder,
		config:      cfg,
		limiter:     newRateLimiter(maxReportsPerWindow, reportWindow),
	}
	operation := huma.Operation{
		OperationID:   "postV1Telemetry",
		Method:        http.MethodPost,
		Path:          "/v1/telemetry",
		DefaultStatus: http.StatusNoContent,
		MaxBodyBytes:  maxTelemetryBodyBytes,
	}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: map[string]any{"platform": "web", "event": "api_failed", "status": 500, "duration_ms": 120},
	})(&operation)
	huma.Register(api, operation, h.report)
}

func (h Handler) report(ctx context.Context, input *ReportInput) (*ReportOutput, error) {
	principal, err := sharedapi.AuthenticateSession(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := validateReport(&input.Body); err != nil {
		return nil, err
	}
	userID := principal.User.ID.String()
	if !h.limiter.allow(userID) {
		return &ReportOutput{}, nil
	}

	body := &input.Body
	switch {
	case isProductEvent(body.Event):
		h.reportProductEvent(ctx, userID, body)
	case body.Event == "unexpected_error":
		h.reportUnexpectedError(ctx, userID, body)
	default:
		h.reportOperational(ctx, userID, body)
	}

	return &ReportOutput{}, nil
}

func (h Handler) reportProductEvent(ctx context.Context, userID string, body *ReportBody) {
	if !h.config.TelemetryEvents {
		return
	}
	event, ok := clientProductEvent(body.Event)
	if !ok {
		return
	}
	// The recorder's gateway routes to PostHog or OTLP, the same as server events.
	domainanalytics.Record(withRequestID(ctx, body), h.recorder, userID, event, body.Platform)
}

func (h Handler) reportUnexpectedError(ctx context.Context, userID string, body *ReportBody) {
	if !h.config.TelemetryErrors {
		return
	}
	reporter, ok := h.recorder.(domainanalytics.ClientErrorRecorder)
	if !ok {
		return
	}
	reporter.ReportClientError(withRequestID(ctx, body), domainanalytics.ClientError{
		DistinctID: userID,
		Platform:   body.Platform,
		Status:     body.Status,
		DurationMs: body.DurationMs,
	})
}

func (h Handler) reportOperational(ctx context.Context, userID string, body *ReportBody) {
	if !h.config.TelemetryLogs {
		return
	}
	attrs := []any{"platform", body.Platform, "event", body.Event}
	if body.Status != nil {
		attrs = append(attrs, "status", *body.Status)
	}
	if body.DurationMs != nil {
		attrs = append(attrs, "duration_ms", *body.DurationMs)
	}
	if body.RequestID != nil && *body.RequestID != "" {
		attrs = append(attrs, "request_id", *body.RequestID)
	}
	attrs = append(attrs, "user_id", userID)
	slog.WarnContext(ctx, observability.ClientDiagnosticMessage, attrs...)
}

func validateReport(body *ReportBody) error {
	if _, ok := platformSet[body.Platform]; !ok {
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "platform is invalid")
	}
	if !isOperationalEvent(body.Event) && !isProductEvent(body.Event) && body.Event != "unexpected_error" {
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "event is invalid")
	}
	if body.Status != nil && (*body.Status < 100 || *body.Status > 599) {
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "status must be between 100 and 599")
	}
	if body.DurationMs != nil && (*body.DurationMs < 0 || *body.DurationMs > maxReportDurationMillis) {
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "duration_ms must be between 0 and 600000")
	}
	if body.RequestID != nil && *body.RequestID != "" {
		parsed, err := uuid.Parse(*body.RequestID)
		if err != nil {
			return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "request_id must be a UUID")
		}
		normalized := parsed.String()
		body.RequestID = &normalized
	}

	return nil
}

func withRequestID(ctx context.Context, body *ReportBody) context.Context {
	if body.RequestID == nil || *body.RequestID == "" {
		return ctx
	}
	return observability.WithRequestID(ctx, *body.RequestID)
}

func isOperationalEvent(event string) bool {
	_, ok := operationalEventSet[event]
	return ok
}

func isProductEvent(event string) bool {
	_, ok := clientProductEvent(event)
	return ok
}

func clientProductEvent(event string) (domainanalytics.Event, bool) {
	for _, candidate := range clientProductEvents {
		if string(candidate) == event {
			return candidate, true
		}
	}
	return "", false
}

func stringSet(values []string) map[string]struct{} {
	set := make(map[string]struct{}, len(values))
	for _, value := range values {
		set[value] = struct{}{}
	}
	return set
}

type reportWindowState struct {
	started time.Time
	count   int
}

type rateLimiter struct {
	mu     sync.Mutex
	limit  int
	window time.Duration
	now    func() time.Time
	states map[string]reportWindowState
}

func newRateLimiter(limit int, window time.Duration) *rateLimiter {
	return &rateLimiter{limit: limit, window: window, now: time.Now, states: make(map[string]reportWindowState)}
}

func (l *rateLimiter) allow(userID string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	now := l.now()
	state, ok := l.states[userID]
	if !ok || now.Sub(state.started) >= l.window {
		if len(l.states) > 1024 {
			for key, existing := range l.states {
				if now.Sub(existing.started) >= l.window {
					delete(l.states, key)
				}
			}
		}
		l.states[userID] = reportWindowState{started: now, count: 1}
		return true
	}
	if state.count >= l.limit {
		return false
	}
	state.count++
	l.states[userID] = state
	return true
}
