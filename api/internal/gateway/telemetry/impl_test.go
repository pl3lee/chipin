package telemetry_test

import (
	"context"
	"log/slog"
	"testing"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	telemetrygateway "github.com/pl3lee/chipin/api/internal/gateway/telemetry"
	"github.com/stretchr/testify/require"
)

type fakeRecorder struct {
	events     []string
	exceptions []domainanalytics.ServerError
	closed     bool
}

func (r *fakeRecorder) SignedUp(_ context.Context, distinctID string, _ domainanalytics.SignedUpProperties) {
	r.events = append(r.events, "signed_up:"+distinctID)
}
func (r *fakeRecorder) GroupCreated(context.Context, string, domainanalytics.GroupCreatedProperties) {
	r.events = append(r.events, "group_created")
}
func (r *fakeRecorder) ExpenseAdded(context.Context, string, domainanalytics.ExpenseAddedProperties) {
	r.events = append(r.events, "expense_added")
}
func (r *fakeRecorder) SettleUpRecorded(context.Context, string) {
	r.events = append(r.events, "settle_up_recorded")
}
func (r *fakeRecorder) CaptureException(_ context.Context, exception domainanalytics.ServerError) {
	r.exceptions = append(r.exceptions, exception)
}
func (r *fakeRecorder) Close(context.Context) error { r.closed = true; return nil }
func (r *fakeRecorder) RecordEvent(_ context.Context, distinctID string, event domainanalytics.Event, platform string, _ domainanalytics.EventProperties) {
	r.events = append(r.events, "record:"+string(event)+":"+distinctID+":"+platform)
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

const rawMessage = "postgres://chipin:hunter2secret@db.internal/chipin"

func TestPosthogRoutingRespectsIndependentGates(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name       string
		events     bool
		errors     bool
		wantEvents int
		wantErrors int
	}{
		{name: "both on", events: true, errors: true, wantEvents: 1, wantErrors: 1},
		{name: "events off", events: false, errors: true, wantErrors: 1},
		{name: "errors off", events: true, errors: false, wantEvents: 1},
		{name: "both off"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			downstream := &fakeRecorder{}
			recorder := telemetrygateway.New(telemetrygateway.Config{
				Provider: "posthog",
				Events:   tt.events,
				Errors:   tt.errors,
				PostHog:  downstream,
			})

			recorder.SignedUp(context.Background(), "person-1", domainanalytics.SignedUpProperties{Provider: "google"})
			domainanalytics.Record(context.Background(), recorder, "person-1", domainanalytics.EventSignInCompleted, "web")
			recorder.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: rawMessage})

			if tt.wantEvents == 1 {
				require.Len(t, downstream.events, 2)
			} else {
				require.Empty(t, downstream.events)
			}
			require.Len(t, downstream.exceptions, tt.wantErrors)
		})
	}
}

func TestOTLPSignalsRespectIndependentGatesAndNeverCarryRawErrors(t *testing.T) {
	t.Parallel()

	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider:    "otlp",
		Events:      true,
		Errors:      true,
		Environment: "testenv",
		Release:     "release-1",
		Signal:      sink.signal,
	})

	domainanalytics.Record(context.Background(), recorder, "person-9", domainanalytics.EventExpenseAdded, "ios")
	recorder.SignedUp(context.Background(), "person-9", domainanalytics.SignedUpProperties{Provider: "apple"})
	recorder.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindPanic, Message: rawMessage})

	require.Len(t, sink.signals, 3)
	require.Equal(t, "event", sink.signals[0].kind)
	require.Equal(t, "expense_added", sink.signals[0].name)
	require.Equal(t, "person-9", sink.signals[0].attrs["user_id"])
	require.Equal(t, "ios", sink.signals[0].attrs["platform"])
	require.Equal(t, "signed_up", sink.signals[1].name)
	require.Equal(t, "apple", sink.signals[1].attrs["provider"])
	require.Equal(t, "error", sink.signals[2].kind)
	require.Equal(t, "panic", sink.signals[2].name)
	require.Equal(t, "panic", sink.signals[2].attrs["kind"])
	for _, signal := range sink.signals {
		for key, value := range signal.attrs {
			require.NotContains(t, key, "hunter2secret")
			require.NotContains(t, value, "hunter2secret")
			require.NotContains(t, value, "db.internal")
		}
	}
}

func TestOTLPEventsOffStillReportsErrors(t *testing.T) {
	t.Parallel()

	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "otlp",
		Errors:   true,
		Signal:   sink.signal,
	})

	recorder.SettleUpRecorded(context.Background(), "person-1")
	recorder.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: rawMessage})

	require.Len(t, sink.signals, 1)
	require.Equal(t, "error", sink.signals[0].kind)
}

func TestOffProviderDropsEverythingAndCloses(t *testing.T) {
	t.Parallel()

	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "off",
		Events:   true,
		Errors:   true,
		Signal:   sink.signal,
	})

	recorder.SignedUp(context.Background(), "person-1", domainanalytics.SignedUpProperties{Provider: "google"})
	recorder.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: rawMessage})
	require.Empty(t, sink.signals)
	require.NoError(t, recorder.Close(context.Background()))
}

func TestPosthogProviderCloseDelegatesDownstream(t *testing.T) {
	t.Parallel()

	downstream := &fakeRecorder{}
	recorder := telemetrygateway.New(telemetrygateway.Config{Provider: "posthog", Events: true, Errors: true, PostHog: downstream})

	require.NoError(t, recorder.Close(context.Background()))
	require.True(t, downstream.closed)
}

func TestReportClientErrorSignalsOnlyForOTLPWithErrorsOn(t *testing.T) {
	t.Parallel()

	sink := &signalSink{}
	recorder := telemetrygateway.New(telemetrygateway.Config{
		Provider: "otlp", Errors: true, Environment: "testenv", Release: "release-1", Signal: sink.signal,
	})
	clientErrors, ok := recorder.(domainanalytics.ClientErrorRecorder)
	require.True(t, ok)
	status := 500
	var duration int64 = 42
	clientErrors.ReportClientError(context.Background(), domainanalytics.ClientError{
		DistinctID: "person-7", Platform: "ios", Status: &status, DurationMs: &duration,
	})

	require.Len(t, sink.signals, 1)
	require.Equal(t, "error", sink.signals[0].kind)
	require.Equal(t, "unexpected_error", sink.signals[0].name)
	require.Equal(t, "person-7", sink.signals[0].attrs["user_id"])
	require.Equal(t, "ios", sink.signals[0].attrs["platform"])
	require.Equal(t, "500", sink.signals[0].attrs["status"])
	require.Equal(t, "42", sink.signals[0].attrs["duration_ms"])
}

func TestReportClientErrorDropsForPostHogOffAndErrorsOff(t *testing.T) {
	t.Parallel()

	for _, tt := range []struct {
		name string
		cfg  telemetrygateway.Config
	}{
		{name: "posthog", cfg: telemetrygateway.Config{Provider: "posthog", Errors: true, PostHog: &fakeRecorder{}}},
		{name: "off", cfg: telemetrygateway.Config{Provider: "off", Errors: true}},
		{name: "otlp errors off", cfg: telemetrygateway.Config{Provider: "otlp", Errors: false}},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			sink := &signalSink{}
			tt.cfg.Signal = sink.signal
			recorder := telemetrygateway.New(tt.cfg)
			clientErrors, ok := recorder.(domainanalytics.ClientErrorRecorder)
			require.True(t, ok)
			clientErrors.ReportClientError(context.Background(), domainanalytics.ClientError{DistinctID: "person-8", Platform: "web"})
			require.Empty(t, sink.signals)
			if downstream, isFake := tt.cfg.PostHog.(*fakeRecorder); isFake {
				require.Empty(t, downstream.events)
				require.Empty(t, downstream.exceptions)
			}
		})
	}
}
