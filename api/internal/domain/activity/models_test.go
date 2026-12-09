package activity

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestKindValid(t *testing.T) {
	t.Parallel()

	validKinds := []Kind{
		KindExpenseCreated,
		KindExpenseUpdated,
		KindExpenseDeleted,
		KindExpenseRestored,
		KindCommentAdded,
		KindItemClaimed,
		KindItemUnclaimed,
		KindPaymentRecorded,
		KindPaymentUpdated,
		KindGroupCreated,
		KindGroupUpdated,
		KindMemberAdded,
		KindMemberRemoved,
		KindMemberJoined,
		KindPlaceholderClaimed,
		KindReminderSent,
	}

	for _, kind := range validKinds {
		require.True(t, kind.Valid(), "kind %q must be valid", kind)
	}

	require.False(t, Kind("expense_archived").Valid())
	require.False(t, Kind("").Valid())
}

func TestRecipientsWithActor(t *testing.T) {
	t.Parallel()

	actor := uuid.MustParse("0195df03-b401-7000-8000-00000000a001")
	participant := uuid.MustParse("0195df03-b401-7000-8000-00000000a002")
	groupMember := uuid.MustParse("0195df03-b401-7000-8000-00000000a003")

	tests := []struct {
		name  string
		input NewActivity
		want  []uuid.UUID
	}{
		{
			name:  "actor is included and first",
			input: NewActivity{ActorUserID: actor, Recipients: []uuid.UUID{participant}},
			want:  []uuid.UUID{actor, participant},
		},
		{
			name:  "duplicates are dropped",
			input: NewActivity{ActorUserID: actor, Recipients: []uuid.UUID{participant, actor, participant, groupMember}},
			want:  []uuid.UUID{actor, participant, groupMember},
		},
		{
			name:  "nil ids are skipped",
			input: NewActivity{ActorUserID: uuid.Nil, Recipients: []uuid.UUID{uuid.Nil, participant}},
			want:  []uuid.UUID{participant},
		},
		{
			name:  "no recipients and no actor",
			input: NewActivity{},
			want:  []uuid.UUID{},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			require.Equal(t, tt.want, tt.input.RecipientsWithActor())
		})
	}
}
