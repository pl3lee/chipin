package observability

import (
	"context"
	"hash/fnv"
	"log/slog"
	"strings"

	"github.com/google/uuid"
)

var clientDiagnosticEvents = map[string]struct{}{
	"api_failed": {}, "network_failed": {}, "upload_failed": {}, "auth_failed": {},
	"slow_request": {}, "unexpected_error": {}, "onboarding_completed": {},
	"settle_up_started": {}, "expense_submission_failed": {}, "receipt_upload_failed": {},
}

var workerWarningMessages = map[string]struct{}{
	"run recurring schedules":                        {},
	"dispatch push notifications":                    {},
	"delete unregistered push devices":               {},
	"send push notifications":                        {},
	"dispatch push notifications for a person":       {},
	"skip a push row that cannot be read":            {},
	"delete stale apple token revocations failed":    {},
	"gave up revoking apple refresh tokens":          {},
	"list pending apple token revocations failed":    {},
	"revoke apple refresh token failed":              {},
	"record apple token revocation failure failed":   {},
	"delete completed apple token revocation failed": {},
	"delete receipt of a deleted account failed":     {},
	"revoke sessions of a deleted account failed":    {},
	"record agent connection use failed":             {},
}

type safeOperationalHandler struct {
	next slog.Handler
}

func newSafeOperationalHandler(next slog.Handler) *safeOperationalHandler {
	return &safeOperationalHandler{next: next}
}

func (h *safeOperationalHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.next.Enabled(ctx, level)
}

func (h *safeOperationalHandler) Handle(ctx context.Context, record slog.Record) error {
	transformed, ok := safeOperationalRecord(ctx, record)
	if !ok {
		return nil
	}
	return h.next.Handle(ctx, transformed)
}

func (h *safeOperationalHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	return h
}

func (h *safeOperationalHandler) WithGroup(name string) slog.Handler {
	return h
}

func safeOperationalRecord(ctx context.Context, record slog.Record) (slog.Record, bool) {
	attrs := map[string]slog.Attr{}
	record.Attrs(func(attr slog.Attr) bool {
		if attr.Value.Kind() == slog.KindGroup {
			return true
		}
		attrs[attr.Key] = attr
		return true
	})

	if value, ok := attrs["chipin.signal"]; ok && value.Value.Kind() == slog.KindBool && value.Value.Bool() {
		return slog.Record{}, false
	}
	if _, ok := attrs["signal.kind"]; ok {
		return slog.Record{}, false
	}

	requestID := RequestID(ctx)
	out := slog.NewRecord(record.Time, record.Level, record.Message, record.PC)
	addRequestID := func() {
		if requestID != "" {
			out.AddAttrs(slog.String("request_id", requestID))
		}
	}

	switch record.Message {
	case "HTTP request completed", "HTTP request failed":
		status, ok := intAttr(attrs["status"])
		if !ok || status < 100 || status > 599 {
			return slog.Record{}, false
		}
		durationMs, _ := intAttr(attrs["duration_ms"])
		if durationMs < 0 {
			durationMs = 0
		}
		sampleID := requestID
		if sampleID == "" {
			if value, ok := attrs["request_id"]; ok {
				sampleID = strings.TrimSpace(value.Value.String())
			}
		}
		retain := status >= 400 || durationMs >= 1000 || sampledRequest(sampleID)
		if !retain {
			return slog.Record{}, false
		}
		method := ""
		if value, ok := attrs["method"]; ok {
			method = value.Value.String()
		}
		out.AddAttrs(slog.String("method", SafeHTTPMethod(method)))
		if route, ok := attrs["route"]; ok && isSafeRoute(route.Value.String()) {
			out.AddAttrs(slog.String("route", route.Value.String()))
		}
		out.AddAttrs(slog.Int("status", int(status)), slog.Int64("duration_ms", durationMs))
		addRequestID()
		return out, true

	case "client diagnostic":
		if record.Level != slog.LevelWarn {
			return slog.Record{}, false
		}
		platform, ok := attrs["platform"]
		if !ok {
			return slog.Record{}, false
		}
		if _, valid := signalPlatforms[platform.Value.String()]; !valid {
			return slog.Record{}, false
		}
		event, ok := attrs["event"]
		if !ok {
			return slog.Record{}, false
		}
		if _, valid := clientDiagnosticEvents[event.Value.String()]; !valid {
			return slog.Record{}, false
		}
		out.AddAttrs(slog.String("platform", platform.Value.String()), slog.String("event", event.Value.String()))
		if status, ok := intAttr(attrs["status"]); ok && status >= 100 && status <= 599 {
			out.AddAttrs(slog.Int("status", int(status)))
		}
		if durationMs, ok := intAttr(attrs["duration_ms"]); ok && durationMs >= 0 && durationMs <= 600000 {
			out.AddAttrs(slog.Int64("duration_ms", durationMs))
		}
		diagnosticRequestID := requestID
		if value, ok := attrs["request_id"]; ok {
			if _, err := uuid.Parse(strings.TrimSpace(value.Value.String())); err == nil {
				diagnosticRequestID = strings.TrimSpace(value.Value.String())
			}
		}
		if diagnosticRequestID != "" {
			if _, err := uuid.Parse(diagnosticRequestID); err == nil {
				out.AddAttrs(slog.String("request_id", diagnosticRequestID))
			} else if requestID != "" {
				out.AddAttrs(slog.String("request_id", requestID))
			}
		}
		if userID, ok := attrs["user_id"]; ok && isSafeToken(strings.TrimSpace(userID.Value.String())) {
			out.AddAttrs(slog.String("user_id", strings.TrimSpace(userID.Value.String())))
		}
		return out, true

	case "internal error":
		out.AddAttrs(slog.String("error_class", "internal_error"))
		addRequestID()
		return out, true

	case "panic":
		out.AddAttrs(slog.String("error_class", "panic"))
		addRequestID()
		if stackAttr, ok := attrs["stack"]; ok && stackAttr.Value.Kind() == slog.KindString && isSafeStack(stackAttr.Value.String()) {
			out.AddAttrs(slog.String("stack", stackAttr.Value.String()))
		}
		return out, true

	default:
		if _, isWorker := workerWarningMessages[record.Message]; !isWorker {
			return slog.Record{}, false
		}
		if record.Level < slog.LevelWarn {
			return slog.Record{}, false
		}
		out.AddAttrs(slog.String("error_class", "worker_error"))
		for _, key := range []string{"count", "created", "messages"} {
			if value, ok := intAttr(attrs[key]); ok && value >= 0 {
				out.AddAttrs(slog.Int64(key, value))
			}
		}
		if userID, ok := attrs["user_id"]; ok {
			if _, err := uuid.Parse(strings.TrimSpace(userID.Value.String())); err == nil {
				out.AddAttrs(slog.String("user_id", strings.TrimSpace(userID.Value.String())))
			}
		}
		addRequestID()
		return out, true
	}
}

func sampledRequest(requestID string) bool {
	if strings.TrimSpace(requestID) == "" {
		return false
	}
	hash := fnv.New32a()
	_, _ = hash.Write([]byte(requestID))
	return hash.Sum32()%10 == 0
}

type httpMethodGuardHandler struct {
	next slog.Handler
}

func newHTTPMethodGuardHandler(next slog.Handler) *httpMethodGuardHandler {
	return &httpMethodGuardHandler{next: next}
}

func (h *httpMethodGuardHandler) Enabled(ctx context.Context, level slog.Level) bool {
	return h.next.Enabled(ctx, level)
}

func (h *httpMethodGuardHandler) Handle(ctx context.Context, record slog.Record) error {
	if record.Message != "HTTP request completed" && record.Message != "HTTP request failed" {
		return h.next.Handle(ctx, record)
	}
	out := slog.NewRecord(record.Time, record.Level, record.Message, record.PC)
	record.Attrs(func(attr slog.Attr) bool {
		out.AddAttrs(guardHTTPMethodAttr(attr))
		return true
	})
	return h.next.Handle(ctx, out)
}

func (h *httpMethodGuardHandler) WithAttrs(attrs []slog.Attr) slog.Handler {
	guarded := make([]slog.Attr, len(attrs))
	for i, attr := range attrs {
		guarded[i] = guardHTTPMethodAttr(attr)
	}
	return &httpMethodGuardHandler{next: h.next.WithAttrs(guarded)}
}

func (h *httpMethodGuardHandler) WithGroup(name string) slog.Handler {
	return &httpMethodGuardHandler{next: h.next.WithGroup(name)}
}

func guardHTTPMethodAttr(attr slog.Attr) slog.Attr {
	switch {
	case attr.Key == "method" && attr.Value.Kind() == slog.KindString:
		return slog.String("method", SafeHTTPMethod(attr.Value.String()))
	case attr.Value.Kind() == slog.KindGroup:
		group := attr.Value.Group()
		pairs := make([]any, 0, len(group)*2)
		for _, item := range group {
			guarded := guardHTTPMethodAttr(item)
			pairs = append(pairs, guarded.Key, guarded.Value.Any())
		}
		return slog.Group(attr.Key, pairs...)
	default:
		return attr
	}
}
