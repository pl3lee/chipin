// Package errlog records unexpected internal errors: the span, the log, and an analytics exception.
package errlog

import (
	"context"
	"errors"
	"log/slog"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/observability"
	"go.opentelemetry.io/otel/codes"
	"go.opentelemetry.io/otel/trace"
)

type analyticsContextKey struct{}

// WithAnalytics attaches the server's analytics recorder to a request, so an unexpected error or a recovered panic can be reported as an exception.
func WithAnalytics(ctx context.Context, recorder domainanalytics.Recorder) context.Context {
	return context.WithValue(ctx, analyticsContextKey{}, recorder)
}

// ReportException sends an unexpected server error to analytics. Nothing is sent when the request has no recorder, which is every request on a server with analytics off, and every request in a test.
func ReportException(ctx context.Context, exception domainanalytics.ServerError) {
	recorder, ok := ctx.Value(analyticsContextKey{}).(domainanalytics.Recorder)
	if !ok || recorder == nil {
		return
	}

	recorder.CaptureException(ctx, exception)
}

func LogInternalError(ctx context.Context, err error) {
	if err == nil {
		return
	}

	class := string(domainanalytics.ServerErrorKindInternal)
	span := trace.SpanFromContext(ctx)
	span.RecordError(errors.New(class))
	span.SetStatus(codes.Error, class)

	attrs := []any{"error_class", class}
	if id := observability.RequestID(ctx); id != "" {
		attrs = append(attrs, "request_id", id)
	}
	slog.ErrorContext(ctx, observability.InternalErrorMessage, attrs...)
	ReportException(ctx, domainanalytics.ServerError{
		Kind:    domainanalytics.ServerErrorKindInternal,
		Message: class,
	})
}
