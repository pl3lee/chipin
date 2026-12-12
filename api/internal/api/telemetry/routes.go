package telemetry

import (
	"context"
	"log/slog"
	"net/http"
	"sync"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	"github.com/pl3lee/chipin/api/internal/config"
	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/observability"
)

const (
	maxTelemetryBodyBytes   = 4096
	maxReportsPerWindow     = 120
	reportWindow            = time.Minute
	maxReportDurationMillis = 600000
)

var platforms = map[string]struct{}{
	"web": {}, "web_server": {}, "ios": {}, "android": {},
}

var operationalEvents = map[string]struct{}{
	"api_failed": {}, "network_failed": {}, "upload_failed": {}, "auth_failed": {}, "slow_request": {},
}

var productEvents = map[string]struct{}{
	"onboarding_completed": {}, "settle_up_started": {}, "expense_submission_failed": {}, "receipt_upload_failed": {},
}

type ReportBody struct {
	Platform   string  `json:"platform"`
	Event      string  `json:"event"`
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
	switch h.config.TelemetryProvider {
	case "posthog":
		domainanalytics.Record(withRequestID(ctx, body), h.recorder, userID, domainanalytics.Event(body.Event), body.Platform)
	case "otlp":
		observability.Signal(withRequestID(ctx, body), "event", body.Event,
			slog.String("user_id", userID),
			slog.String("platform", body.Platform),
		)
	}
}

func (h Handler) reportUnexpectedError(ctx context.Context, userID string, body *ReportBody) {
	if h.config.TelemetryProvider != "otlp" || !h.config.TelemetryErrors {
		return
	}
	attrs := []slog.Attr{
		slog.String("user_id", userID),
		slog.String("platform", body.Platform),
	}
	if body.Status != nil {
		attrs = append(attrs, slog.Int("status", *body.Status))
	}
	if body.DurationMs != nil {
		attrs = append(attrs, slog.Int64("duration_ms", *body.DurationMs))
	}
	observability.Signal(withRequestID(ctx, body), "error", "unexpected_error", attrs...)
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
	slog.WarnContext(ctx, "client diagnostic", attrs...)
}

func validateReport(body *ReportBody) error {
	if _, ok := platforms[body.Platform]; !ok {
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
	_, ok := operationalEvents[event]
	return ok
}

func isProductEvent(event string) bool {
	_, ok := productEvents[event]
	return ok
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
