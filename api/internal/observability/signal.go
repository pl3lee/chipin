package observability

import (
	"context"
	"log/slog"
	"strconv"
	"strings"
	"sync"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
)

const (
	HTTPRequestMessage      = "HTTP request completed"
	ClientDiagnosticMessage = "client diagnostic"
)

type requestIDContextKey struct{}

func WithRequestID(ctx context.Context, id string) context.Context {
	id = strings.TrimSpace(id)
	if !isSafeToken(id) {
		return ctx
	}
	return context.WithValue(ctx, requestIDContextKey{}, id)
}

func RequestID(ctx context.Context) string {
	if ctx == nil {
		return ""
	}
	id, _ := ctx.Value(requestIDContextKey{}).(string)
	return id
}

type signalState struct {
	mu     sync.Mutex
	logger *slog.Logger
	events bool
	errors bool
}

var signals signalState

var signalPlatforms = map[string]struct{}{
	"web": {}, "web_server": {}, "ios": {}, "android": {}, "server": {}, "api": {},
}

var signalProviders = map[string]struct{}{
	"google": {}, "apple": {}, "review": {},
}

var signalSplitMethods = map[string]struct{}{
	"equal": {}, "exact": {}, "percent": {}, "shares": {}, "adjustment": {}, "itemized": {},
}

var signalMethods = map[string]struct{}{
	"GET": {}, "POST": {}, "PUT": {}, "PATCH": {}, "DELETE": {}, "HEAD": {}, "OPTIONS": {},
}

func Signal(ctx context.Context, kind string, name string, attrs ...slog.Attr) {
	if ctx == nil {
		ctx = context.Background()
	}
	switch kind {
	case "event":
		if !domainanalytics.IsAllowedEvent(domainanalytics.Event(name)) {
			return
		}
	case "error":
		if !isSignalErrorName(name) {
			return
		}
	default:
		return
	}

	signals.mu.Lock()
	logger := signals.logger
	enabled := signals.events
	if kind == "error" {
		enabled = signals.errors
	}
	signals.mu.Unlock()
	if logger == nil || !enabled {
		return
	}

	filtered := make([]any, 0, len(attrs)+4)
	filtered = append(filtered, "chipin.signal", true, "signal.kind", kind, "signal.name", name)
	if id := RequestID(ctx); id != "" {
		filtered = append(filtered, "request_id", id)
	}
	for _, attr := range attrs {
		if key, value, ok := safeSignalAttr(attr); ok {
			filtered = append(filtered, key, value)
		}
	}

	if kind == "error" {
		logger.ErrorContext(ctx, name, filtered...)
		return
	}
	logger.InfoContext(ctx, name, filtered...)
}

func SafeHTTPMethod(method string) string {
	if _, ok := signalMethods[method]; ok {
		return method
	}
	return "UNKNOWN"
}

func isSignalErrorName(name string) bool {
	return name == "unexpected_error" ||
		name == string(domainanalytics.ServerErrorKindInternal) ||
		name == string(domainanalytics.ServerErrorKindPanic)
}

func safeSignalAttr(attr slog.Attr) (string, any, bool) {
	switch attr.Key {
	case "user_id":
		value := attr.Value.String()
		if attr.Value.Kind() != slog.KindString || !isSafeToken(value) {
			return "", nil, false
		}
		return attr.Key, value, true
	case "platform":
		value := attr.Value.String()
		if _, ok := signalPlatforms[value]; !ok {
			return "", nil, false
		}
		return attr.Key, value, true
	case "provider":
		value := attr.Value.String()
		if _, ok := signalProviders[value]; !ok {
			return "", nil, false
		}
		return attr.Key, value, true
	case "kind":
		value := attr.Value.String()
		if !isSafeToken(value) {
			return "", nil, false
		}
		return attr.Key, value, true
	case "split_method":
		value := attr.Value.String()
		if _, ok := signalSplitMethods[value]; !ok {
			return "", nil, false
		}
		return attr.Key, value, true
	case "in_group":
		if attr.Value.Kind() != slog.KindBool {
			return "", nil, false
		}
		return attr.Key, attr.Value.Bool(), true
	case "status":
		value, ok := intAttr(attr)
		if !ok || value < 100 || value > 599 {
			return "", nil, false
		}
		return attr.Key, int(value), true
	case "duration_ms":
		value, ok := intAttr(attr)
		if !ok || value < 0 || value > 600000 {
			return "", nil, false
		}
		return attr.Key, value, true
	case "method":
		value := attr.Value.String()
		if _, ok := signalMethods[value]; !ok {
			return "", nil, false
		}
		return attr.Key, value, true
	case "route":
		value := attr.Value.String()
		if !isSafeRoute(value) {
			return "", nil, false
		}
		return attr.Key, value, true
	case "error_class":
		value := attr.Value.String()
		if !isSignalErrorName(value) {
			return "", nil, false
		}
		return attr.Key, value, true
	case "environment", "release":
		value := attr.Value.String()
		if attr.Value.Kind() != slog.KindString || !isSafeToken(value) {
			return "", nil, false
		}
		return attr.Key, value, true
	case "severity":
		value := attr.Value.String()
		switch value {
		case "debug", "info", "warn", "warning", "error":
			return attr.Key, value, true
		default:
			return "", nil, false
		}
	default:
		return "", nil, false
	}
}

func isSafeToken(value string) bool {
	if value == "" || len(value) > 64 {
		return false
	}
	for _, r := range value {
		if r == '@' || r == '/' || r == '?' || r == '#' || r == ' ' || r == '\t' || r == '\n' || r == '\r' {
			return false
		}
	}
	return true
}

func isSafeRoute(value string) bool {
	if value == "" || len(value) > 128 || !strings.HasPrefix(value, "/") {
		return false
	}
	if strings.Contains(value, "?") || strings.Contains(value, "#") || strings.Contains(value, "://") || strings.Contains(value, "//") || strings.Contains(value, "@") || strings.Contains(value, " ") {
		return false
	}
	if strings.Contains(value, "cia_") || strings.Contains(value, "cir_") || strings.Contains(value, "cic_") {
		return false
	}
	for _, r := range value {
		switch {
		case r >= 'a' && r <= 'z', r >= 'A' && r <= 'Z', r >= '0' && r <= '9':
		case r == '/' || r == '_' || r == '-' || r == '.' || r == '{' || r == '}' || r == ':' || r == '[' || r == ']' || r == '(' || r == ')' || r == '*' || r == '+' || r == '|' || r == ',':
		default:
			return false
		}
	}
	return true
}

func intAttr(attr slog.Attr) (int64, bool) {
	switch attr.Value.Kind() {
	case slog.KindInt64:
		return attr.Value.Int64(), true
	case slog.KindUint64:
		value := attr.Value.Uint64()
		if value > 9223372036854775807 {
			return 0, false
		}
		return int64(value), true
	case slog.KindFloat64:
		value := attr.Value.Float64()
		if value != float64(int64(value)) {
			return 0, false
		}
		return int64(value), true
	case slog.KindString:
		value, err := strconv.ParseInt(strings.TrimSpace(attr.Value.String()), 10, 64)
		return value, err == nil
	default:
		return 0, false
	}
}

func setSignalLogger(logger *slog.Logger, events bool, errEnabled bool) {
	signals.mu.Lock()
	defer signals.mu.Unlock()
	signals.logger = logger
	signals.events = events
	signals.errors = errEnabled
}

func clearSignalLogger(logger *slog.Logger) {
	signals.mu.Lock()
	defer signals.mu.Unlock()
	if signals.logger == logger {
		signals.logger = nil
		signals.events = false
		signals.errors = false
	}
}
