// Package analytics names everything a ChipIn server reports to product
// analytics: the four product events below and unexpected server errors. A
// report carries a person's internal id and the few facts defined here, never an
// email address, a name, an amount, a currency, a note or any other free text.
package analytics

import "context"

// Event is the name of a product event as PostHog receives it.
type Event string

const (
	EventSignedUp         Event = "signed_up"
	EventGroupCreated     Event = "group_created"
	EventExpenseAdded     Event = "expense_added"
	EventSettleUpRecorded Event = "settle_up_recorded"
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
