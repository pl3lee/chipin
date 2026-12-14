package analytics

import "context"

// Noop is the recorder of a server with analytics off: every report is dropped
// and nothing leaves the server.
type Noop struct{}

func (Noop) SignedUp(context.Context, string, SignedUpProperties)                {}
func (Noop) GroupCreated(context.Context, string, GroupCreatedProperties)        {}
func (Noop) ExpenseAdded(context.Context, string, ExpenseAddedProperties)        {}
func (Noop) SettleUpRecorded(context.Context, string)                            {}
func (Noop) CaptureException(context.Context, ServerError)                       {}
func (Noop) Close(context.Context) error                                         { return nil }
func (Noop) RecordEvent(context.Context, string, Event, string, EventProperties) {}
