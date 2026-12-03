package shared

import (
	"context"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
)

type analyticsContextKey struct{}

// WithAnalytics attaches the server's analytics recorder to a request, so an
// unexpected error or a recovered panic can be reported as an exception.
func WithAnalytics(ctx context.Context, recorder domainanalytics.Recorder) context.Context {
	return context.WithValue(ctx, analyticsContextKey{}, recorder)
}

// ReportException sends an unexpected server error to analytics. Nothing is
// sent when the request has no recorder, which is every request on a server with
// analytics off, and every request in a test.
func ReportException(ctx context.Context, exception domainanalytics.ServerError) {
	recorder, ok := ctx.Value(analyticsContextKey{}).(domainanalytics.Recorder)
	if !ok || recorder == nil {
		return
	}

	recorder.CaptureException(ctx, exception)
}
