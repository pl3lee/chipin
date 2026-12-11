package push_test

import (
	"strings"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainpush "github.com/pl3lee/chipin/api/internal/domain/push"
	"github.com/stretchr/testify/require"
)

var (
	recipientID  = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000001")
	actorID      = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000002")
	otherActorID = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000003")
	strangerID   = uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000004")
	groupID      = uuid.MustParse("019d37b7-0002-7aaa-8aaa-000000000001")
	expenseID    = uuid.MustParse("019d37b7-0003-7aaa-8aaa-000000000001")
	activityID   = uuid.MustParse("019d37b7-0004-7aaa-8aaa-000000000001")
	now          = time.Date(2026, 11, 20, 18, 0, 0, 0, time.UTC)
)

var allPreferences = domainpush.Preferences{Expenses: true, Payments: true, Comments: true}

func minorPtr(value int64) *int64 {
	return &value
}

func subjectPtr(personID uuid.UUID) *uuid.UUID {
	return &personID
}

// involvedExpense is a 84.20 USD dinner the recipient owes half of and another
// person paid for.
func involvedExpense() domainpush.ExpenseContext {
	return domainpush.ExpenseContext{
		ID:          expenseID,
		Description: "Dinner",
		TotalMinor:  8420,
		Currency:    "USD",
		OwedMinor:   minorPtr(4210),
	}
}

func pendingRow(kind domainactivity.Kind, expense domainpush.ExpenseContext) domainpush.PendingRow {
	return domainpush.PendingRow{
		ActivityID: activityID,
		Kind:       kind,
		ActorID:    actorID,
		ActorName:  "Sam Chen",
		GroupID:    groupID,
		GroupName:  "Flat",
		Expense:    expense,
		Payload:    domainactivity.Payload{ExpenseDescription: "Dinner", TotalMinor: minorPtr(8420), Currency: "USD"},
		CreatedAt:  now.Add(-time.Minute),
	}
}

func TestPushes(t *testing.T) {
	t.Parallel()

	paymentExpense := func(payerID uuid.UUID, receiverID uuid.UUID) domainpush.ExpenseContext {
		return domainpush.ExpenseContext{
			ID:           expenseID,
			Description:  "Payment",
			TotalMinor:   2450,
			Currency:     "USD",
			PayerID:      payerID,
			PayerName:    "Grandma",
			ReceiverID:   receiverID,
			ReceiverName: "Grandma",
		}
	}

	tests := []struct {
		name        string
		row         domainpush.PendingRow
		preferences domainpush.Preferences
		want        bool
	}{
		{
			name:        "expense_created pushes to an involved recipient",
			row:         pendingRow(domainactivity.KindExpenseCreated, involvedExpense()),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_created pushes to a payer",
			row:         pendingRow(domainactivity.KindExpenseCreated, domainpush.ExpenseContext{ID: expenseID, PaidMinor: minorPtr(8420)}),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_created skips a recipient who is not on the expense",
			row:         pendingRow(domainactivity.KindExpenseCreated, domainpush.ExpenseContext{ID: expenseID}),
			preferences: allPreferences,
		},
		{
			name:        "expense_created skips when expenses are off",
			row:         pendingRow(domainactivity.KindExpenseCreated, involvedExpense()),
			preferences: domainpush.Preferences{Payments: true, Comments: true},
		},
		{
			name:        "expense_updated pushes a changed amount",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "amount"),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_updated pushes a changed currency",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "currency"),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_updated pushes changed payers",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "payers"),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_updated pushes a changed split",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "description", "split"),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_updated skips a rename",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "description", "notes"),
			preferences: allPreferences,
		},
		{
			name:        "expense_updated skips a recipient the edit removed",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, domainpush.ExpenseContext{ID: expenseID}), "split"),
			preferences: allPreferences,
		},
		{
			name:        "expense_updated skips when expenses are off",
			row:         withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "amount"),
			preferences: domainpush.Preferences{Payments: true, Comments: true},
		},
		{
			name:        "expense_deleted pushes to a recipient who was involved",
			row:         pendingRow(domainactivity.KindExpenseDeleted, involvedExpense()),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "expense_deleted skips a recipient who was not involved",
			row:         pendingRow(domainactivity.KindExpenseDeleted, domainpush.ExpenseContext{ID: expenseID}),
			preferences: allPreferences,
		},
		{
			name:        "member_added pushes to the added person",
			row:         withSubject(pendingRow(domainactivity.KindMemberAdded, domainpush.ExpenseContext{}), recipientID),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "member_added skips another member",
			row:         withSubject(pendingRow(domainactivity.KindMemberAdded, domainpush.ExpenseContext{}), otherActorID),
			preferences: allPreferences,
		},
		{
			name:        "member_added skips when expenses are off",
			row:         withSubject(pendingRow(domainactivity.KindMemberAdded, domainpush.ExpenseContext{}), recipientID),
			preferences: domainpush.Preferences{Payments: true, Comments: true},
		},
		{
			name:        "payment_recorded pushes to the receiver",
			row:         pendingRow(domainactivity.KindPaymentRecorded, paymentExpense(actorID, recipientID)),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "payment_recorded pushes to the payer",
			row:         pendingRow(domainactivity.KindPaymentRecorded, paymentExpense(recipientID, otherActorID)),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "payment_recorded skips someone who is neither payer nor receiver",
			row:         pendingRow(domainactivity.KindPaymentRecorded, paymentExpense(otherActorID, otherActorID)),
			preferences: allPreferences,
		},
		{
			name:        "payment_recorded skips when payments are off",
			row:         pendingRow(domainactivity.KindPaymentRecorded, paymentExpense(actorID, recipientID)),
			preferences: domainpush.Preferences{Expenses: true, Comments: true},
		},
		{
			name: "payment_recorded skips the actor even when they are the payer",
			row: func() domainpush.PendingRow {
				row := pendingRow(domainactivity.KindPaymentRecorded, paymentExpense(recipientID, otherActorID))
				row.ActorID = recipientID
				return row
			}(),
			preferences: allPreferences,
		},
		{
			name:        "reminder_sent pushes to the reminded person",
			row:         withSubject(pendingRow(domainactivity.KindReminderSent, domainpush.ExpenseContext{}), recipientID),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "reminder_sent skips another person",
			row:         withSubject(pendingRow(domainactivity.KindReminderSent, domainpush.ExpenseContext{}), otherActorID),
			preferences: allPreferences,
		},
		{
			name:        "reminder_sent skips when payments are off",
			row:         withSubject(pendingRow(domainactivity.KindReminderSent, domainpush.ExpenseContext{}), recipientID),
			preferences: domainpush.Preferences{Expenses: true, Comments: true},
		},
		{
			name:        "comment_added pushes to an involved recipient",
			row:         pendingRow(domainactivity.KindCommentAdded, involvedExpense()),
			preferences: allPreferences,
			want:        true,
		},
		{
			name:        "comment_added skips a recipient who left the expense",
			row:         pendingRow(domainactivity.KindCommentAdded, domainpush.ExpenseContext{ID: expenseID}),
			preferences: allPreferences,
		},
		{
			name:        "comment_added skips when comments are off",
			row:         pendingRow(domainactivity.KindCommentAdded, involvedExpense()),
			preferences: domainpush.Preferences{Expenses: true, Payments: true},
		},
		{
			name:        "group_created never pushes",
			row:         pendingRow(domainactivity.KindGroupCreated, domainpush.ExpenseContext{}),
			preferences: allPreferences,
		},
		{
			name:        "item_claimed never pushes",
			row:         pendingRow(domainactivity.KindItemClaimed, involvedExpense()),
			preferences: allPreferences,
		},
		{
			name: "a row the recipient already read stays skipped",
			row: func() domainpush.PendingRow {
				row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
				row.Read = true
				return row
			}(),
			preferences: allPreferences,
		},
		{
			name: "the actor never gets a push",
			row: func() domainpush.PendingRow {
				row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
				row.ActorID = recipientID
				return row
			}(),
			preferences: allPreferences,
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, test.want, domainpush.Pushes(test.row, recipientID, test.preferences))
		})
	}
}

// withChangedFields sets the edit's changed fields.
func withChangedFields(row domainpush.PendingRow, fields ...string) domainpush.PendingRow {
	row.Payload.ChangedFields = fields

	return row
}

// withSubject sets the activity payload's subject person.
func withSubject(row domainpush.PendingRow, personID uuid.UUID) domainpush.PendingRow {
	row.Payload.SubjectPersonID = subjectPtr(personID)

	return row
}

func TestDecide(t *testing.T) {
	t.Parallel()

	secondActivityID := uuid.MustParse("019d37b7-0004-7aaa-8aaa-000000000002")
	thirdActivityID := uuid.MustParse("019d37b7-0004-7aaa-8aaa-000000000003")
	fourthActivityID := uuid.MustParse("019d37b7-0004-7aaa-8aaa-000000000004")
	staleActivityID := uuid.MustParse("019d37b7-0004-7aaa-8aaa-000000000005")

	tests := []struct {
		name  string
		batch domainpush.Batch
		want  domainpush.Decision
	}{
		{
			name: "expense_created with no effect",
			batch: batchOf(
				pendingRow(domainactivity.KindExpenseCreated, domainpush.ExpenseContext{
					ID: expenseID, Description: "Dinner", TotalMinor: 8420, Currency: "USD", OwedMinor: minorPtr(4210), PaidMinor: minorPtr(4210),
				}),
			),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen added Dinner.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "expense_created when the recipient owes",
			batch: batchOf(pendingRow(domainactivity.KindExpenseCreated, involvedExpense())),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen added Dinner. You owe 42.10 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "expense_created when the recipient gets money back",
			batch: batchOf(pendingRow(domainactivity.KindExpenseCreated, domainpush.ExpenseContext{
				ID: expenseID, Description: "Dinner", TotalMinor: 500, Currency: "USD", PaidMinor: minorPtr(500),
			})),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen added Dinner. You get back 5.00 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "expense_created without a group",
			batch: func() domainpush.Batch {
				row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
				row.GroupName = ""
				return batchOf(row)
			}(),
			want: domainpush.Decision{
				Title: "ChipIn", Body: "Sam Chen added Dinner. You owe 42.10 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "expense_updated when the recipient now owes",
			batch: batchOf(withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, domainpush.ExpenseContext{
				ID: expenseID, Description: "Dinner", TotalMinor: 6000, Currency: "USD", PaidMinor: minorPtr(3000), OwedMinor: minorPtr(6000),
			}), "amount")),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen changed Dinner. Now you owe 30.00 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "expense_updated with no effect",
			batch: batchOf(withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, domainpush.ExpenseContext{
				ID: expenseID, Description: "Dinner", TotalMinor: 8400, Currency: "USD", PaidMinor: minorPtr(4200), OwedMinor: minorPtr(4200),
			}), "split")),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen changed Dinner.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "expense_updated without a money field",
			batch: batchOf(withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, involvedExpense()), "description")),
			want:  domainpush.Decision{Badge: 2},
		},
		{
			name:  "expense_deleted",
			batch: batchOf(pendingRow(domainactivity.KindExpenseDeleted, involvedExpense())),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen deleted Dinner (84.20 USD).", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "member_added",
			batch: batchOf(withSubject(pendingRow(domainactivity.KindMemberAdded, domainpush.ExpenseContext{}), recipientID)),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen added you to Flat.", Path: "/group/" + groupID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "payment_recorded to the receiver",
			batch: batchOf(pendingRow(domainactivity.KindPaymentRecorded, domainpush.ExpenseContext{
				ID: expenseID, TotalMinor: 2450, Currency: "USD", PayerID: otherActorID, PayerName: "Grandma", ReceiverID: recipientID, ReceiverName: "Alex",
			})),
			want: domainpush.Decision{
				Title: "Flat", Body: "Grandma paid you 24.50 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "payment_recorded to the payer",
			batch: batchOf(pendingRow(domainactivity.KindPaymentRecorded, domainpush.ExpenseContext{
				ID: expenseID, TotalMinor: 2450, Currency: "USD", PayerID: recipientID, PayerName: "Alex", ReceiverID: otherActorID, ReceiverName: "Grandma",
			})),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen recorded your 24.50 USD payment to Grandma.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "reminder_sent",
			batch: batchOf(withSubject(pendingRow(domainactivity.KindReminderSent, domainpush.ExpenseContext{}), recipientID)),
			want: domainpush.Decision{
				Title: "ChipIn", Body: "Sam Chen reminded you to settle up.", Path: "/friend/" + actorID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "comment_added keeps a short comment",
			batch: batchOf(withComment(pendingRow(domainactivity.KindCommentAdded, involvedExpense()), "thanks!")),
			want: domainpush.Decision{
				Title: "Dinner", Body: "Sam Chen: thanks!", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "comment_added keeps exactly 120 characters",
			batch: batchOf(withComment(pendingRow(domainactivity.KindCommentAdded, involvedExpense()), strings.Repeat("a", 120))),
			want: domainpush.Decision{
				Title: "Dinner", Body: "Sam Chen: " + strings.Repeat("a", 120), Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "comment_added cuts a longer comment to 120 characters with an ellipsis",
			batch: batchOf(withComment(pendingRow(domainactivity.KindCommentAdded, involvedExpense()), strings.Repeat("a", 121))),
			want: domainpush.Decision{
				Title: "Dinner", Body: "Sam Chen: " + strings.Repeat("a", 119) + "…", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "an agent's activity says so",
			batch: func() domainpush.Batch {
				row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
				row.ViaAgent = true
				return batchOf(row)
			}(),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen (via agent) added Dinner. You owe 42.10 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name: "two rows from one actor become one push",
			batch: batchOf(
				pendingRow(domainactivity.KindExpenseCreated, involvedExpense()),
				func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindExpenseDeleted, involvedExpense())
					row.ActivityID = secondActivityID
					return row
				}(),
			),
			want: domainpush.Decision{
				Title: "ChipIn", Body: "2 updates from Sam Chen", Path: "/activity", Badge: 2,
				Sent: []uuid.UUID{activityID, secondActivityID},
			},
		},
		{
			name: "one other actor is counted once",
			batch: batchOf(
				pendingRow(domainactivity.KindExpenseCreated, involvedExpense()),
				func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindCommentAdded, involvedExpense())
					row.ActivityID = secondActivityID
					return row
				}(),
				func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
					row.ActivityID = thirdActivityID
					row.ActorID = otherActorID
					row.ActorName = "Grandma"
					return row
				}(),
			),
			want: domainpush.Decision{
				Title: "ChipIn", Body: "3 updates from Sam Chen and 1 other", Path: "/activity", Badge: 2,
				Sent: []uuid.UUID{activityID, secondActivityID, thirdActivityID},
			},
		},
		{
			name: "several other actors are counted once each",
			batch: batchOf(
				pendingRow(domainactivity.KindExpenseCreated, involvedExpense()),
				func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
					row.ActivityID = secondActivityID
					row.ActorID = otherActorID
					row.ActorName = "Grandma"
					return row
				}(),
				func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindExpenseCreated, involvedExpense())
					row.ActivityID = thirdActivityID
					row.ActorID = otherActorID
					row.ActorName = "Grandma"
					return row
				}(),
				func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindCommentAdded, involvedExpense())
					row.ActivityID = fourthActivityID
					row.ActorID = strangerID
					row.ActorName = "Dev"
					return row
				}(),
			),
			want: domainpush.Decision{
				Title: "ChipIn", Body: "4 updates from Sam Chen and 2 others", Path: "/activity", Badge: 2,
				Sent: []uuid.UUID{activityID, secondActivityID, thirdActivityID, fourthActivityID},
			},
		},
		{
			name: "rows that skip stay out of the push",
			batch: batchOf(
				withComment(pendingRow(domainactivity.KindCommentAdded, involvedExpense()), "see you at 8"),
				withChangedFields(func() domainpush.PendingRow {
					row := pendingRow(domainactivity.KindExpenseUpdated, involvedExpense())
					row.ActivityID = secondActivityID
					return row
				}(), "notes"),
			),
			want: domainpush.Decision{
				Title: "Dinner", Body: "Sam Chen: see you at 8", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{activityID},
			},
		},
		{
			name:  "a row older than an hour never pushes",
			batch: batchOf(ago(pendingRow(domainactivity.KindExpenseCreated, involvedExpense()), domainpush.StaleAfter+time.Minute)),
			want:  domainpush.Decision{Badge: 2},
		},
		{
			name: "a stale row stays out of a combined push",
			batch: batchOf(
				withActivityID(ago(pendingRow(domainactivity.KindExpenseCreated, involvedExpense()), domainpush.StaleAfter+time.Minute), staleActivityID),
				withActivityID(withChangedFields(pendingRow(domainactivity.KindExpenseUpdated, domainpush.ExpenseContext{
					ID: expenseID, Description: "Dinner", TotalMinor: 6000, Currency: "USD", PaidMinor: minorPtr(3000), OwedMinor: minorPtr(6000),
				}), "amount"), secondActivityID),
			),
			want: domainpush.Decision{
				Title: "Flat", Body: "Sam Chen changed Dinner. Now you owe 30.00 USD.", Path: "/expense/" + expenseID.String(), Badge: 2, Sent: []uuid.UUID{secondActivityID},
			},
		},
		{
			name:  "every row skipping sends nothing",
			batch: batchOf(pendingRow(domainactivity.KindGroupCreated, domainpush.ExpenseContext{})),
			want:  domainpush.Decision{Badge: 2},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			require.Empty(t, cmp.Diff(test.want, domainpush.Decide(test.batch, now)))
		})
	}
}

func ago(row domainpush.PendingRow, age time.Duration) domainpush.PendingRow {
	row.CreatedAt = now.Add(-age)

	return row
}

func withActivityID(row domainpush.PendingRow, activityID uuid.UUID) domainpush.PendingRow {
	row.ActivityID = activityID

	return row
}

func batchOf(rows ...domainpush.PendingRow) domainpush.Batch {
	return domainpush.Batch{UserID: recipientID, Preferences: allPreferences, UnreadCount: 2, Rows: rows}
}

func withComment(row domainpush.PendingRow, comment string) domainpush.PendingRow {
	row.Payload.CommentBody = comment

	return row
}

func TestDecisionMessages(t *testing.T) {
	t.Parallel()

	decision := domainpush.Decision{Title: "Flat", Body: "Sam Chen added Dinner.", Path: "/expense/" + expenseID.String(), Badge: 4, Sent: []uuid.UUID{activityID}}

	require.Empty(t, cmp.Diff([]domainpush.Message{
		{Token: "ExpoPushToken[one]", Title: "Flat", Body: "Sam Chen added Dinner.", Badge: 4, Path: "/expense/" + expenseID.String()},
		{Token: "ExpoPushToken[two]", Title: "Flat", Body: "Sam Chen added Dinner.", Badge: 4, Path: "/expense/" + expenseID.String()},
	}, decision.Messages([]domainpush.Token{"ExpoPushToken[one]", "ExpoPushToken[two]"})))
}

func TestDue(t *testing.T) {
	t.Parallel()

	rowAt := func(age time.Duration) domainpush.PendingRow {
		return domainpush.PendingRow{ActivityID: activityID, CreatedAt: now.Add(-age)}
	}

	tests := []struct {
		name string
		rows []domainpush.PendingRow
		want bool
	}{
		{name: "no rows", rows: nil},
		{name: "the only row is 19 seconds old", rows: []domainpush.PendingRow{rowAt(19 * time.Second)}},
		{name: "the only row is exactly 20 seconds old", rows: []domainpush.PendingRow{rowAt(20 * time.Second)}, want: true},
		{name: "the newest row is 30 seconds old", rows: []domainpush.PendingRow{rowAt(90 * time.Second), rowAt(30 * time.Second)}, want: true},
		{name: "the newest row is 5 seconds old and the oldest 119", rows: []domainpush.PendingRow{rowAt(119 * time.Second), rowAt(5 * time.Second)}},
		{name: "the oldest row is 2 minutes old", rows: []domainpush.PendingRow{rowAt(2 * time.Minute), rowAt(time.Second)}, want: true},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, test.want, domainpush.Due(test.rows, now))
		})
	}
}

func TestParseToken(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		raw     string
		want    domainpush.Token
		wantErr error
	}{
		{name: "ExponentPushToken", raw: "ExponentPushToken[AbCdEf123]", want: "ExponentPushToken[AbCdEf123]"},
		{name: "ExpoPushToken", raw: "ExpoPushToken[AbCdEf123]", want: "ExpoPushToken[AbCdEf123]"},
		{name: "trimmed", raw: "  ExpoPushToken[AbCdEf123] ", want: "ExpoPushToken[AbCdEf123]"},
		{name: "200 characters", raw: "ExpoPushToken[" + strings.Repeat("a", 185) + "]", want: domainpush.Token("ExpoPushToken[" + strings.Repeat("a", 185) + "]")},
		{name: "empty", raw: "", wantErr: domainpush.ErrInvalidToken},
		{name: "201 characters", raw: "ExpoPushToken[" + strings.Repeat("a", 186) + "]", wantErr: domainpush.ErrInvalidToken},
		{name: "not an Expo token", raw: "fcm-token", wantErr: domainpush.ErrInvalidToken},
		{name: "no brackets", raw: "ExpoPushToken", wantErr: domainpush.ErrInvalidToken},
		{name: "empty brackets", raw: "ExpoPushToken[]", wantErr: domainpush.ErrInvalidToken},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			token, err := domainpush.ParseToken(test.raw)
			if test.wantErr != nil {
				require.ErrorIs(t, err, test.wantErr)
				return
			}

			require.NoError(t, err)
			require.Empty(t, cmp.Diff(test.want, token))
		})
	}
}

func TestParsePlatform(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name    string
		raw     string
		want    domainpush.Platform
		wantErr error
	}{
		{name: "ios", raw: "ios", want: domainpush.PlatformIOS},
		{name: "android", raw: "android", want: domainpush.PlatformAndroid},
		{name: "trimmed", raw: " ios ", want: domainpush.PlatformIOS},
		{name: "unknown", raw: "web", wantErr: domainpush.ErrInvalidPlatform},
		{name: "empty", raw: "", wantErr: domainpush.ErrInvalidPlatform},
		{name: "wrong case", raw: "iOS", wantErr: domainpush.ErrInvalidPlatform},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			platform, err := domainpush.ParsePlatform(test.raw)
			if test.wantErr != nil {
				require.ErrorIs(t, err, test.wantErr)
				return
			}

			require.NoError(t, err)
			require.Empty(t, cmp.Diff(test.want, platform))
		})
	}
}
