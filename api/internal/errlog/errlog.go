// Package errlog records unexpected internal errors: the span, the log, and an analytics exception.
package errlog

import (
	"context"
	"log/slog"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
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

	errString := err.Error()
	span := trace.SpanFromContext(ctx)
	span.RecordError(err)
	span.SetStatus(codes.Error, errString)

	slog.ErrorContext(ctx, "internal error", "error", errString)
	ReportException(ctx, domainanalytics.ServerError{
		Kind:    domainanalytics.ServerErrorKindInternal,
		Message: errString,
	})
}
