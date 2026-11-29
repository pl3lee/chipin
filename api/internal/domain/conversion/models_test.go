package conversion

import (
	"testing"

	"github.com/google/uuid"
	"github.com/stretchr/testify/require"
)

func TestScopeRefLockKeyNamesTheScope(t *testing.T) {
	t.Parallel()

	groupID := uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	require.Equal(t, "group:"+groupID.String(), ScopeRef{Kind: ScopeGroup, GroupID: groupID}.LockKey())
	require.Equal(t,
		ScopeRef{Kind: ScopeDirect, PersonIDs: []uuid.UUID{alexID, beaID}}.LockKey(),
		ScopeRef{Kind: ScopeDirect, PersonIDs: []uuid.UUID{beaID, alexID}}.LockKey(),
		"a friendship locks on its two people, whichever one acts",
	)
	require.NotEqual(t,
		ScopeRef{Kind: ScopeDirect, PersonIDs: []uuid.UUID{alexID, beaID}}.LockKey(),
		ScopeRef{Kind: ScopeDirect, PersonIDs: []uuid.UUID{alexID, cyID}}.LockKey(),
	)
}
