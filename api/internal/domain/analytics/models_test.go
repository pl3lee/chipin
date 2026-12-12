package analytics_test

import (
	"context"
	"testing"

	domainanalytics "github.com/pl3lee/chipin/api/internal/domain/analytics"
	"github.com/stretchr/testify/require"
)

type recordedEvent struct {
	distinctID string
	event      domainanalytics.Event
	platform   string
	properties domainanalytics.EventProperties
}

type extendedRecorder struct {
	events     []recordedEvent
	signedUp   []domainanalytics.SignedUpProperties
	exceptions []domainanalytics.ServerError
}

func (r *extendedRecorder) SignedUp(_ context.Context, _ string, properties domainanalytics.SignedUpProperties) {
	r.signedUp = append(r.signedUp, properties)
}
func (r *extendedRecorder) GroupCreated(context.Context, string, domainanalytics.GroupCreatedProperties) {
}
func (r *extendedRecorder) ExpenseAdded(context.Context, string, domainanalytics.ExpenseAddedProperties) {
}
func (r *extendedRecorder) SettleUpRecorded(context.Context, string) {}
func (r *extendedRecorder) CaptureException(_ context.Context, exception domainanalytics.ServerError) {
	r.exceptions = append(r.exceptions, exception)
}
func (r *extendedRecorder) Close(context.Context) error { return nil }
func (r *extendedRecorder) RecordEvent(_ context.Context, distinctID string, event domainanalytics.Event, platform string, properties domainanalytics.EventProperties) {
	r.events = append(r.events, recordedEvent{distinctID: distinctID, event: event, platform: platform, properties: properties})
}

type plainRecorder struct {
	signedUp     []domainanalytics.SignedUpProperties
	groupCreated []domainanalytics.GroupCreatedProperties
	expenseAdded []domainanalytics.ExpenseAddedProperties
	settleUps    int
	expenseIDs   []string
}

func (r *plainRecorder) SignedUp(_ context.Context, _ string, properties domainanalytics.SignedUpProperties) {
	r.signedUp = append(r.signedUp, properties)
}
func (r *plainRecorder) GroupCreated(_ context.Context, _ string, properties domainanalytics.GroupCreatedProperties) {
	r.groupCreated = append(r.groupCreated, properties)
}
func (r *plainRecorder) ExpenseAdded(_ context.Context, distinctID string, properties domainanalytics.ExpenseAddedProperties) {
	r.expenseAdded = append(r.expenseAdded, properties)
	r.expenseIDs = append(r.expenseIDs, distinctID)
}
func (r *plainRecorder) SettleUpRecorded(context.Context, string)                      { r.settleUps++ }
func (r *plainRecorder) CaptureException(context.Context, domainanalytics.ServerError) {}
func (r *plainRecorder) Close(context.Context) error                                   { return nil }

func boolPtr(value bool) *bool { return &value }

func TestRecordRoutesAdditionalEventsToTheExtendedRecorder(t *testing.T) {
	t.Parallel()

	recorder := &extendedRecorder{}
	inGroup := true
	domainanalytics.RecordWithProperties(context.Background(), recorder, "person-1", domainanalytics.EventExpenseEdited, "ios", domainanalytics.EventProperties{InGroup: &inGroup, SplitMethod: "equal"})
	domainanalytics.Record(context.Background(), recorder, "person-1", domainanalytics.EventSignInCompleted, "web")

	want := []recordedEvent{
		{distinctID: "person-1", event: domainanalytics.EventExpenseEdited, platform: "ios", properties: domainanalytics.EventProperties{InGroup: boolPtr(true), SplitMethod: "equal"}},
		{distinctID: "person-1", event: domainanalytics.EventSignInCompleted, platform: "web"},
	}
	require.Equal(t, want, recorder.events)
}

func TestRecordFallsBackToTypedMethodsForExistingEvents(t *testing.T) {
	t.Parallel()

	recorder := &plainRecorder{}
	domainanalytics.RecordWithProperties(context.Background(), recorder, "person-2", domainanalytics.EventSignedUp, "", domainanalytics.EventProperties{Provider: "apple"})
	domainanalytics.RecordWithProperties(context.Background(), recorder, "person-2", domainanalytics.EventExpenseAdded, "", domainanalytics.EventProperties{InGroup: boolPtr(false), SplitMethod: "shares"})
	domainanalytics.Record(context.Background(), recorder, "person-2", domainanalytics.EventSettleUpRecorded, "")

	require.Equal(t, []domainanalytics.SignedUpProperties{{Provider: "apple"}}, recorder.signedUp)
	require.Equal(t, []domainanalytics.ExpenseAddedProperties{{InGroup: false, SplitMethod: "shares"}}, recorder.expenseAdded)
	require.Equal(t, 1, recorder.settleUps)
}

func TestRecordDropsAdditionalEventsForPlainRecorders(t *testing.T) {
	t.Parallel()

	recorder := &plainRecorder{}
	domainanalytics.Record(context.Background(), recorder, "person-3", domainanalytics.EventGroupJoined, "android")

	require.Empty(t, recorder.signedUp)
	require.Empty(t, recorder.groupCreated)
	require.Empty(t, recorder.expenseAdded)
	require.Zero(t, recorder.settleUps)
}

func TestRecordDropsEventsOutsideTheAllowlist(t *testing.T) {
	t.Parallel()

	recorder := &extendedRecorder{}
	domainanalytics.Record(context.Background(), recorder, "person-6", domainanalytics.Event("expense_deleted_by_name"), "web")
	domainanalytics.Record(context.Background(), recorder, "person-6", domainanalytics.Event(""), "web")

	require.Empty(t, recorder.events)
}

func TestRecordWithNilRecorderDoesNotPanic(t *testing.T) {
	t.Parallel()

	require.NotPanics(t, func() {
		domainanalytics.Record(context.Background(), nil, "person-4", domainanalytics.EventReceiptUploaded, "web")
		domainanalytics.RecordWithProperties(context.Background(), nil, "person-4", domainanalytics.EventExpenseDeleted, "", domainanalytics.EventProperties{})
	})
}

func TestNoopRecordsAdditionalEvents(t *testing.T) {
	t.Parallel()

	var recorder domainanalytics.Recorder = domainanalytics.Noop{}
	domainanalytics.Record(context.Background(), recorder, "person-5", domainanalytics.EventInviteAccepted, "ios")
}
