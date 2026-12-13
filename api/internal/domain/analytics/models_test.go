package analytics_test

import (
	"context"
	"testing"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

type extendedRecorderMock struct {
	*domainanalytics.RecorderMock
	*domainanalytics.ExtendedRecorderMock
}

func newExtendedRecorderMock(t *testing.T) *extendedRecorderMock {
	t.Helper()
	return &extendedRecorderMock{
		RecorderMock:         domainanalytics.NewRecorderMock(t),
		ExtendedRecorderMock: domainanalytics.NewExtendedRecorderMock(t),
	}
}

func boolPtr(value bool) *bool { return &value }

func TestRecordRoutesAdditionalEventsToTheExtendedRecorder(t *testing.T) {
	t.Parallel()

	recorder := newExtendedRecorderMock(t)
	inGroup := true
	recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, "person-1", domainanalytics.EventExpenseEdited, "ios", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: "equal"}).Once()
	recorder.ExtendedRecorderMock.EXPECT().RecordEvent(mock.Anything, "person-1", domainanalytics.EventSignInCompleted, "web", domainanalytics.EventProperties{}).Once()

	domainanalytics.RecordWithProperties(context.Background(), recorder, "person-1", domainanalytics.EventExpenseEdited, "ios", domainanalytics.EventProperties{InGroup: boolPtr(true), SplitMethod: "equal"})
	domainanalytics.Record(context.Background(), recorder, "person-1", domainanalytics.EventSignInCompleted, "web")
}

func TestRecordFallsBackToTypedMethodsForExistingEvents(t *testing.T) {
	t.Parallel()

	recorder := domainanalytics.NewRecorderMock(t)
	recorder.EXPECT().SignedUp(mock.Anything, "person-2", domainanalytics.SignedUpProperties{Provider: "apple"}).Once()
	recorder.EXPECT().ExpenseAdded(mock.Anything, "person-2", domainanalytics.ExpenseAddedProperties{InGroup: false, SplitMethod: "shares"}).Once()
	recorder.EXPECT().SettleUpRecorded(mock.Anything, "person-2").Once()

	domainanalytics.RecordWithProperties(context.Background(), recorder, "person-2", domainanalytics.EventSignedUp, "", domainanalytics.EventProperties{Provider: "apple"})
	domainanalytics.RecordWithProperties(context.Background(), recorder, "person-2", domainanalytics.EventExpenseAdded, "", domainanalytics.EventProperties{InGroup: boolPtr(false), SplitMethod: "shares"})
	domainanalytics.Record(context.Background(), recorder, "person-2", domainanalytics.EventSettleUpRecorded, "")
}

func TestRecordDropsAdditionalEventsForPlainRecorders(t *testing.T) {
	t.Parallel()

	recorder := domainanalytics.NewRecorderMock(t)

	domainanalytics.Record(context.Background(), recorder, "person-3", domainanalytics.EventGroupJoined, "android")
}

func TestRecordDropsEventsOutsideTheAllowlist(t *testing.T) {
	t.Parallel()

	recorder := newExtendedRecorderMock(t)

	domainanalytics.Record(context.Background(), recorder, "person-6", domainanalytics.Event("expense_deleted_by_name"), "web")
	domainanalytics.Record(context.Background(), recorder, "person-6", domainanalytics.Event(""), "web")
}

func TestRecordWithNilRecorderDoesNotPanic(t *testing.T) {
	t.Parallel()

	require.NotPanics(t, func() {
		domainanalytics.Record(context.Background(), nil, "person-4", domainanalytics.EventReceiptUploaded, "web")
		domainanalytics.RecordWithProperties(context.Background(), nil, "person-4", domainanalytics.EventExpenseDeleted, "", domainanalytics.EventProperties{})
	})
}
