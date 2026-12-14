// Package telemetry routes ChipIn's product events and unexpected server
// errors to the one destination the operator configured: a PostHog project,
// an OTLP collector through the observability Signal path, or nowhere. The
// events and errors gates are independent, so either stream can be on alone.
package telemetry

import (
	"context"
	"log/slog"
	"strings"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
)

// SignalFunc is the safe structured reporting path for the OTLP provider:
// kind is "event" or "error" and name is a fixed event or error name.
type SignalFunc func(ctx context.Context, kind string, name string, attrs ...slog.Attr)

// Config is the resolved telemetry routing for one server. Provider is
// "posthog", "otlp" or "off"; anything else routes nowhere.
type Config struct {
	Provider    string
	Events      bool
	Errors      bool
	Environment string
	Release     string
	PostHog     domainanalytics.Recorder
	Signal      SignalFunc
}

type recorder struct {
	provider    string
	events      bool
	errors      bool
	environment string
	release     string
	posthog     domainanalytics.Recorder
	signal      SignalFunc
}

// New returns the recorder that routes through cfg's provider and gates.
func New(cfg Config) domainanalytics.Recorder {
	return &recorder{
		provider:    strings.ToLower(strings.TrimSpace(cfg.Provider)),
		events:      cfg.Events,
		errors:      cfg.Errors,
		environment: cfg.Environment,
		release:     cfg.Release,
		posthog:     cfg.PostHog,
		signal:      cfg.Signal,
	}
}

func (r *recorder) SignedUp(ctx context.Context, distinctID string, properties domainanalytics.SignedUpProperties) {
	r.routeEvent(ctx, distinctID, domainanalytics.EventSignedUp, "", domainanalytics.EventProperties{Provider: properties.Provider})
}

func (r *recorder) GroupCreated(ctx context.Context, distinctID string, properties domainanalytics.GroupCreatedProperties) {
	r.routeEvent(ctx, distinctID, domainanalytics.EventGroupCreated, "", domainanalytics.EventProperties{Kind: properties.Kind})
}

func (r *recorder) ExpenseAdded(ctx context.Context, distinctID string, properties domainanalytics.ExpenseAddedProperties) {
	inGroup := properties.InGroup
	r.routeEvent(ctx, distinctID, domainanalytics.EventExpenseAdded, "", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: properties.SplitMethod})
}

func (r *recorder) SettleUpRecorded(ctx context.Context, distinctID string) {
	r.routeEvent(ctx, distinctID, domainanalytics.EventSettleUpRecorded, "", domainanalytics.EventProperties{})
}

func (r *recorder) RecordEvent(ctx context.Context, distinctID string, event domainanalytics.Event, platform string, properties domainanalytics.EventProperties) {
	r.routeEvent(ctx, distinctID, event, platform, properties)
}

func (r *recorder) CaptureException(ctx context.Context, exception domainanalytics.ServerError) {
	if !r.errors || !r.routed() {
		return
	}

	if r.provider == "posthog" {
		if r.posthog != nil {
			r.posthog.CaptureException(ctx, exception)
		}
		return
	}

	if r.signal == nil {
		return
	}

	name := errorName(exception.Kind)
	attrs := []slog.Attr{
		slog.String("kind", name),
		slog.String("severity", "error"),
	}
	attrs = r.withEnvironment(attrs)
	r.signal(ctx, "error", name, attrs...)
}

// ReportClientError routes one client unexpected error. It is OTLP only:
// PostHog providers receive sanitized SDK exceptions from the clients and
// SSR directly, so here they (and the off provider, or errors off) drop it.
func (r *recorder) ReportClientError(ctx context.Context, report domainanalytics.ClientError) {
	if !r.errors || r.provider != "otlp" || r.signal == nil {
		return
	}
	attrs := []slog.Attr{slog.String("user_id", report.DistinctID)}
	if report.Platform != "" {
		attrs = append(attrs, slog.String("platform", report.Platform))
	}
	if report.Status != nil {
		attrs = append(attrs, slog.Int("status", *report.Status))
	}
	if report.DurationMs != nil {
		attrs = append(attrs, slog.Int64("duration_ms", *report.DurationMs))
	}
	attrs = r.withEnvironment(attrs)
	r.signal(ctx, "error", "unexpected_error", attrs...)
}

func (r *recorder) Close(ctx context.Context) error {
	if r.provider == "posthog" && r.posthog != nil {
		return r.posthog.Close(ctx)
	}

	return nil
}

func (r *recorder) routed() bool {
	return r.provider == "posthog" || r.provider == "otlp"
}

func (r *recorder) routeEvent(ctx context.Context, distinctID string, event domainanalytics.Event, platform string, properties domainanalytics.EventProperties) {
	if !r.events || !r.routed() || !domainanalytics.IsAllowedEvent(event) {
		return
	}

	if r.provider == "posthog" {
		domainanalytics.RecordWithProperties(ctx, r.posthog, distinctID, event, platform, properties)
		return
	}

	r.signalEvent(ctx, distinctID, event, platform, properties)
}

func (r *recorder) signalEvent(ctx context.Context, distinctID string, event domainanalytics.Event, platform string, properties domainanalytics.EventProperties) {
	if r.signal == nil {
		return
	}

	attrs := []slog.Attr{slog.String("user_id", distinctID)}
	if platform != "" {
		attrs = append(attrs, slog.String("platform", platform))
	}
	if properties.Provider != "" {
		attrs = append(attrs, slog.String("provider", properties.Provider))
	}
	if properties.Kind != "" {
		attrs = append(attrs, slog.String("kind", properties.Kind))
	}
	if properties.SplitMethod != "" {
		attrs = append(attrs, slog.String("split_method", properties.SplitMethod))
	}
	if properties.InGroup != nil {
		attrs = append(attrs, slog.Bool("in_group", *properties.InGroup))
	}
	attrs = r.withEnvironment(attrs)

	r.signal(ctx, "event", string(event), attrs...)
}

func (r *recorder) withEnvironment(attrs []slog.Attr) []slog.Attr {
	if r.environment != "" {
		attrs = append(attrs, slog.String("environment", r.environment))
	}
	if r.release != "" {
		attrs = append(attrs, slog.String("release", r.release))
	}

	return attrs
}

// errorName is the stable Signal name for one server error. The raw message
// never reaches a provider.
func errorName(kind domainanalytics.ServerErrorKind) string {
	if kind == domainanalytics.ServerErrorKindPanic {
		return "panic"
	}

	return "internal_error"
}
