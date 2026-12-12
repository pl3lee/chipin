// Package analytics names everything a ChipIn server reports to product
// analytics: the product events below and unexpected server errors. A
// report carries a person's internal id and the few facts defined here, never an
// email address, a name, an amount, a currency, a note or any other free text.
package analytics

import "context"

// Event is the name of a product event as PostHog receives it.
type Event string

const (
	EventSignedUp                Event = "signed_up"
	EventGroupCreated            Event = "group_created"
	EventExpenseAdded            Event = "expense_added"
	EventSettleUpRecorded        Event = "settle_up_recorded"
	EventSignInCompleted         Event = "sign_in_completed"
	EventInviteCreated           Event = "invite_created"
	EventInviteAccepted          Event = "invite_accepted"
	EventGroupJoined             Event = "group_joined"
	EventExpenseEdited           Event = "expense_edited"
	EventExpenseDeleted          Event = "expense_deleted"
	EventReceiptUploaded         Event = "receipt_uploaded"
	EventOnboardingCompleted     Event = "onboarding_completed"
	EventSettleUpStarted         Event = "settle_up_started"
	EventExpenseSubmissionFailed Event = "expense_submission_failed"
	EventReceiptUploadFailed     Event = "receipt_upload_failed"
)

// ServerErrorKind says which unexpected path produced an exception report.
type ServerErrorKind string

const (
	// ServerErrorKindInternal is a handler that returned an internal error.
	ServerErrorKindInternal ServerErrorKind = "internal_error"
	// ServerErrorKindPanic is a panic that the recovery middleware caught.
	ServerErrorKindPanic ServerErrorKind = "panic"
)

// ServerError is one unexpected server error, reported as a PostHog exception.
type ServerError struct {
	Kind    ServerErrorKind
	Message string
}

// SignedUpProperties is the whole payload of signed_up.
type SignedUpProperties struct {
	// Provider is the sign-in provider that created the person: google or apple.
	Provider string
}

// GroupCreatedProperties is the whole payload of group_created.
type GroupCreatedProperties struct {
	// Kind is the group's kind: home, trip, couple or other.
	Kind string
}

// ExpenseAddedProperties is the whole payload of expense_added.
type ExpenseAddedProperties struct {
	// InGroup is false for a direct expense between friends.
	InGroup bool
	// SplitMethod is equal, exact, percent, shares, adjustment or itemized.
	SplitMethod string
}

// IsAllowedEvent reports whether event is one of the named product events
// a server may report. Anything else is dropped before it reaches a provider.
func IsAllowedEvent(event Event) bool {
	switch event {
	case EventSignedUp, EventGroupCreated, EventExpenseAdded, EventSettleUpRecorded,
		EventSignInCompleted, EventInviteCreated, EventInviteAccepted, EventGroupJoined,
		EventExpenseEdited, EventExpenseDeleted, EventReceiptUploaded,
		EventOnboardingCompleted, EventSettleUpStarted, EventExpenseSubmissionFailed, EventReceiptUploadFailed:
		return true
	}

	return false
}

// EventProperties are the categorical facts an additional product event may
// carry. Every field is optional and empty means absent.
type EventProperties struct {
	Provider    string
	Kind        string
	SplitMethod string
	InGroup     *bool
}

// Recorder receives every report. DistinctID is the internal id of the person
// who caused a product event; exceptions carry the server's own id instead,
// because an unexpected failure has no authenticated person to name.
type Recorder interface {
	SignedUp(ctx context.Context, distinctID string, properties SignedUpProperties)
	GroupCreated(ctx context.Context, distinctID string, properties GroupCreatedProperties)
	ExpenseAdded(ctx context.Context, distinctID string, properties ExpenseAddedProperties)
	SettleUpRecorded(ctx context.Context, distinctID string)
	CaptureException(ctx context.Context, exception ServerError)
	// Close flushes what is queued and stops the recorder.
	Close(ctx context.Context) error
}

// ExtendedRecorder is implemented by recorders that accept the additional
// product events Record reports. It is separate from Recorder so existing
// implementations and mocks keep satisfying Recorder unchanged.
type ExtendedRecorder interface {
	RecordEvent(ctx context.Context, distinctID string, event Event, platform string, properties EventProperties)
}

// ClientError is one client-reported unexpected error: the reporting
// person's internal id, their platform, and the optional validated status
// and duration of the client failure. It carries no client-supplied text.
type ClientError struct {
	DistinctID string
	Platform   string
	Status     *int
	DurationMs *int64
}

// ClientErrorRecorder is implemented by recorders that can route a client
// unexpected error to their configured provider. It is separate from
// Recorder so recorders without that routing keep satisfying Recorder.
type ClientErrorRecorder interface {
	ReportClientError(ctx context.Context, report ClientError)
}

// Record reports one additional product event. A nil recorder, or an event
// outside the allowlist, reports nothing.
func Record(ctx context.Context, recorder Recorder, distinctID string, event Event, platform string) {
	RecordWithProperties(ctx, recorder, distinctID, event, platform, EventProperties{})
}

// RecordWithProperties is Record with the event's categorical properties.
func RecordWithProperties(ctx context.Context, recorder Recorder, distinctID string, event Event, platform string, properties EventProperties) {
	if recorder == nil || !IsAllowedEvent(event) {
		return
	}
	if extended, ok := recorder.(ExtendedRecorder); ok {
		extended.RecordEvent(ctx, distinctID, event, platform, properties)
		return
	}

	switch event {
	case EventSignedUp:
		recorder.SignedUp(ctx, distinctID, SignedUpProperties{Provider: properties.Provider})
	case EventGroupCreated:
		recorder.GroupCreated(ctx, distinctID, GroupCreatedProperties{Kind: properties.Kind})
	case EventExpenseAdded:
		recorder.ExpenseAdded(ctx, distinctID, ExpenseAddedProperties{InGroup: properties.InGroup != nil && *properties.InGroup, SplitMethod: properties.SplitMethod})
	case EventSettleUpRecorded:
		recorder.SettleUpRecorded(ctx, distinctID)
	}
}
