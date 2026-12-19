package httpapi

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/observability"
)

func requestIDMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := observability.RequestID(r.Context())
		if id == "" {
			inbound := r.Header.Get("X-Request-ID")
			if _, err := uuid.Parse(inbound); err == nil {
				id = inbound
			} else {
				generated, err := uuid.NewV7()
				if err != nil {
					id = uuid.NewString() //nolint:forbidigo // not a row ID
				} else {
					id = generated.String()
				}
			}
		}
		w.Header().Set("X-Request-ID", id)
		next.ServeHTTP(w, r.WithContext(observability.WithRequestID(r.Context(), id)))
	})
}

func requestLoggingMiddleware(next http.Handler) http.Handler {
	return requestIDMiddleware(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/healthz" || r.URL.Path == "/v1/telemetry" {
			next.ServeHTTP(w, r)
			return
		}

		start := time.Now()
		recorder := &statusRecorder{ResponseWriter: w}
		next.ServeHTTP(recorder, r)

		status := recorder.status
		if status == 0 {
			status = http.StatusOK
		}
		route := chi.RouteContext(r.Context()).RoutePattern()
		if route == "" {
			route = "unmatched"
		}

		attrs := []any{
			"method", observability.SafeHTTPMethod(r.Method),
			"route", route,
			"status", status,
			"duration_ms", time.Since(start).Milliseconds(),
			"request_id", observability.RequestID(r.Context()),
		}
		switch {
		case status >= http.StatusInternalServerError:
			slog.ErrorContext(r.Context(), observability.HTTPRequestMessage, attrs...)
		case status >= http.StatusBadRequest:
			slog.WarnContext(r.Context(), observability.HTTPRequestMessage, attrs...)
		default:
			slog.InfoContext(r.Context(), observability.HTTPRequestMessage, attrs...)
		}
	}))
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(status int) {
	if r.status != 0 {
		return
	}
	r.status = status
	r.ResponseWriter.WriteHeader(status)
}

func (r *statusRecorder) Write(body []byte) (int, error) {
	if r.status == 0 {
		r.status = http.StatusOK
	}
	return r.ResponseWriter.Write(body)
}

func (r *statusRecorder) Unwrap() http.ResponseWriter {
	return r.ResponseWriter
}
