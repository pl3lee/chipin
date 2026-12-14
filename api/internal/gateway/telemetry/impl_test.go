package telemetry_test

import (
	"context"
	"log/slog"
	"testing"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	telemetrygateway "github.com/pl3lee/chipin/api/internal/gateway/telemetry"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type downstreamRecorderMock struct {
	*domainanalytics.RecorderMock
	*domainanalytics.ExtendedRecorderMock
}

func newDownstreamRecorderMock(t *testing.T) *downstreamRecorderMock {
	t.Helper()
	return &downstreamRecorderMock{
		RecorderMock:         domainanalytics.NewRecorderMock(t),
		ExtendedRecorderMock: domainanalytics.NewExtendedRecorderMock(t),
	}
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
		name   string
		events bool
		errors bool
	}{
		{name: "both on", events: true, errors: true},
		{name: "events off", events: false, errors: true},
		{name: "errors off", events: true, errors: false},
		{name: "both off"},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			downstream := newDownstreamRecorderMock(t)
			if tt.events {
				downstream.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, "person-1", domainanalytics.EventSignedUp, "", domainanalytics.EventProperties{Provider: "google"}).Once()
				downstream.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, "person-1", domainanalytics.EventSignInCompleted, "web", domainanalytics.EventProperties{}).Once()
			}
			if tt.errors {
				downstream.RecorderMock.EXPECT().CaptureException(mock.Anything, domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: rawMessage}).Once()
			}
			recorder := telemetrygateway.New(telemetrygateway.Config{
				Provider: "posthog",
				Events:   tt.events,
				Errors:   tt.errors,
				PostHog:  downstream,
			})

			recorder.SignedUp(context.Background(), "person-1", domainanalytics.SignedUpProperties{Provider: "google"})
			domainanalytics.Record(context.Background(), recorder, "person-1", domainanalytics.EventSignInCompleted, "web")
			recorder.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: rawMessage})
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

	downstream := newDownstreamRecorderMock(t)
	downstream.RecorderMock.EXPECT().Close(mock.Anything).Return(nil).Once()
	recorder := telemetrygateway.New(telemetrygateway.Config{Provider: "posthog", Events: true, Errors: true, PostHog: downstream})

	require.NoError(t, recorder.Close(context.Background()))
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
		name     string
		provider string
		errors   bool
		testDown bool
	}{
		{name: "posthog", provider: "posthog", errors: true, testDown: true},
		{name: "off", provider: "off", errors: true},
		{name: "otlp errors off", provider: "otlp", errors: false},
	} {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			sink := &signalSink{}
			cfg := telemetrygateway.Config{Provider: tt.provider, Errors: tt.errors, Signal: sink.signal}
			if tt.testDown {
				cfg.PostHog = newDownstreamRecorderMock(t)
			}
			recorder := telemetrygateway.New(cfg)
			clientErrors, ok := recorder.(domainanalytics.ClientErrorRecorder)
			require.True(t, ok)
			clientErrors.ReportClientError(context.Background(), domainanalytics.ClientError{DistinctID: "person-8", Platform: "web"})
			require.Empty(t, sink.signals)
		})
	}
}
