package posthog

import (
	"context"
	"testing"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/pl3lee/chipin/api/internal/observability"
	posthog "github.com/posthog/posthog-go"
	"github.com/stretchr/testify/require"
)

type fakePosthogClient struct {
	posthog.Client
	captures   []posthog.Capture
	exceptions []posthog.Exception
}

func (c *fakePosthogClient) Enqueue(message posthog.Message) error {
	switch typed := message.(type) {
	case posthog.Capture:
		c.captures = append(c.captures, typed)
	case posthog.Exception:
		c.exceptions = append(c.exceptions, typed)
	}

	return nil
}

func (c *fakePosthogClient) Close() error { return nil }

func (c *fakePosthogClient) CloseWithContext(context.Context) error { return nil }

func TestRecordEventCapturesOnlySafeProperties(t *testing.T) {
	t.Parallel()

	fake := &fakePosthogClient{}
	client := &Client{client: fake}
	inGroup := true

	client.RecordEvent(context.Background(), "person-1", domainanalytics.EventExpenseEdited, "ios", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: "equal"})
	client.RecordEvent(context.Background(), "person-2", domainanalytics.EventSignInCompleted, "web", domainanalytics.EventProperties{Provider: "google"})

	require.Len(t, fake.captures, 2)
	require.Equal(t, "expense_edited", fake.captures[0].Event)
	require.Equal(t, "person-1", fake.captures[0].DistinctId)
	require.ElementsMatch(t, []string{"platform", "in_group", "split_method", "application"}, propertyKeys(fake.captures[0].Properties))
	require.Equal(t, "ios", fake.captures[0].Properties["platform"])
	require.Equal(t, true, fake.captures[0].Properties["in_group"])
	require.Equal(t, "sign_in_completed", fake.captures[1].Event)
	require.Equal(t, "google", fake.captures[1].Properties["provider"])
	require.Equal(t, "web", fake.captures[1].Properties["platform"])
}

func TestCaptureExceptionNeverForwardsTheRawMessage(t *testing.T) {
	t.Parallel()

	fake := &fakePosthogClient{}
	client := &Client{client: fake}
	const raw = "postgres://chipin:hunter2secret@db.internal/chipin?token=abc123"

	client.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindPanic, Message: raw})
	client.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: raw})

	require.Len(t, fake.exceptions, 2)
	require.Equal(t, "Panic", fake.exceptions[0].ExceptionList[0].Type)
	require.Equal(t, "InternalError", fake.exceptions[1].ExceptionList[0].Type)
	for _, exception := range fake.exceptions {
		require.NotContains(t, exception.ExceptionList[0].Value, "hunter2secret")
		require.NotContains(t, exception.ExceptionList[0].Value, "db.internal")
		for key, value := range exception.Properties {
			require.NotContains(t, key, "hunter2secret")
			require.NotContains(t, value, "hunter2secret")
		}
	}
}

func propertyKeys(properties posthog.Properties) []string {
	keys := make([]string, 0, len(properties))
	for key := range properties {
		keys = append(keys, key)
	}

	return keys
}

func TestRecordEventAttachesEnvironmentReleaseAndRequestID(t *testing.T) {
	t.Parallel()

	fake := &fakePosthogClient{}
	client := &Client{client: fake, environment: "production", release: "abc123"}
	ctx := observability.WithRequestID(context.Background(), "019d37b7-0001-7aaa-8aaa-000000000001")

	client.RecordEvent(ctx, "person-1", domainanalytics.EventExpenseEdited, "ios", domainanalytics.EventProperties{SplitMethod: "equal"})

	require.Len(t, fake.captures, 1)
	require.Equal(t, "production", fake.captures[0].Properties["environment"])
	require.Equal(t, "abc123", fake.captures[0].Properties["release"])
	require.Equal(t, "019d37b7-0001-7aaa-8aaa-000000000001", fake.captures[0].Properties["request_id"])
}

func TestCaptureExceptionAttachesEnvironmentReleaseAndRequestID(t *testing.T) {
	t.Parallel()

	fake := &fakePosthogClient{}
	client := &Client{client: fake, environment: "production", release: "abc123"}
	ctx := observability.WithRequestID(context.Background(), "019d37b7-0001-7aaa-8aaa-000000000002")

	client.CaptureException(ctx, domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: "raw secret"})

	require.Len(t, fake.exceptions, 1)
	require.Equal(t, "production", fake.exceptions[0].Properties["environment"])
	require.Equal(t, "abc123", fake.exceptions[0].Properties["release"])
	require.Equal(t, "019d37b7-0001-7aaa-8aaa-000000000002", fake.exceptions[0].Properties["request_id"])
	require.NotContains(t, fake.exceptions[0].ExceptionList[0].Value, "raw secret")
}

func TestEveryReportCarriesTheChipinApplicationTag(t *testing.T) {
	t.Parallel()

	fake := &fakePosthogClient{}
	client := &Client{client: fake}

	client.SignedUp(context.Background(), "person-1", domainanalytics.SignedUpProperties{Provider: "google"})
	client.RecordEvent(context.Background(), "person-2", domainanalytics.EventReceiptUploaded, "ios", domainanalytics.EventProperties{})
	client.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindPanic, Message: "raw secret"})

	require.Len(t, fake.captures, 2)
	for _, capture := range fake.captures {
		require.Equal(t, "chipin", capture.Properties["application"])
	}
	require.Len(t, fake.exceptions, 1)
	require.Equal(t, "chipin", fake.exceptions[0].Properties["application"])
	require.NotContains(t, fake.exceptions[0].ExceptionList[0].Value, "raw secret")
}

func TestCaptureExceptionStripsBuildPathsFromFrames(t *testing.T) {
	t.Parallel()

	fake := &fakePosthogClient{}
	client := &Client{client: fake}

	client.CaptureException(context.Background(), domainanalytics.ServerError{Kind: domainanalytics.ServerErrorKindInternal, Message: "raw"})

	require.Len(t, fake.exceptions, 1)
	require.NotNil(t, fake.exceptions[0].ExceptionList[0].Stacktrace)
	frames := fake.exceptions[0].ExceptionList[0].Stacktrace.Frames
	require.NotEmpty(t, frames)
	sawCapture := false
	for _, frame := range frames {
		require.NotContains(t, frame.Filename, "/")
		require.NotContains(t, frame.Filename, "chipin")
		if frame.Function != "" {
			require.Positive(t, frame.LineNo)
		}
		if frame.Function != "" && frame.Filename != "" {
			sawCapture = true
		}
	}
	require.True(t, sawCapture)
}
