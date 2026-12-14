package conversion

import (
	"testing"

	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/stretchr/testify/require"
)

func TestRenameLegsPersonMergesTheLegsThatBecomeOne(t *testing.T) {
	t.Parallel()

	legs := []Leg{
		{
			PersonID: alexID,
			From:     []money.Money{{Currency: "USD", AmountMinor: 100}, {Currency: "EUR", AmountMinor: 20}},
			To:       money.Money{Currency: "CAD", AmountMinor: 180},
		},
		{
			PersonID: beaID,
			From:     []money.Money{{Currency: "EUR", AmountMinor: -20}, {Currency: "USD", AmountMinor: -40}},
			To:       money.Money{Currency: "CAD", AmountMinor: -90},
		},
		{
			PersonID: cyID,
			From:     []money.Money{{Currency: "USD", AmountMinor: -60}},
			To:       money.Money{Currency: "CAD", AmountMinor: -90},
		},
	}

	renamed := RenameLegsPerson(legs, beaID, alexID)
	require.Equal(t, []Leg{
		{
			PersonID: alexID,
			From:     []money.Money{{Currency: "USD", AmountMinor: 60}},
			To:       money.Money{Currency: "CAD", AmountMinor: 90},
		},
		{
			PersonID: cyID,
			From:     []money.Money{{Currency: "USD", AmountMinor: -60}},
			To:       money.Money{Currency: "CAD", AmountMinor: -90},
		},
	}, renamed)
}

func TestRenameLegsPersonKeepsTheTargetBalanceLast(t *testing.T) {
	t.Parallel()

	legs := []Leg{
		{
			PersonID: alexID,
			From:     []money.Money{{Currency: "USD", AmountMinor: 100}, {Currency: "CAD", AmountMinor: 500}},
			To:       money.Money{Currency: "CAD", AmountMinor: 600},
		},
		{
			PersonID: beaID,
			From:     []money.Money{{Currency: "CAD", AmountMinor: -200}, {Currency: "USD", AmountMinor: -40}},
			To:       money.Money{Currency: "CAD", AmountMinor: -240},
		},
	}

	require.Equal(t, []Leg{{
		PersonID: alexID,
		From: []money.Money{
			{Currency: "USD", AmountMinor: 60},
			{Currency: "CAD", AmountMinor: 300},
		},
		To: money.Money{Currency: "CAD", AmountMinor: 360},
	}}, RenameLegsPerson(legs, beaID, alexID))
}

func TestRenameLegsPersonKeepsALegWithoutACounterpart(t *testing.T) {
	t.Parallel()

	legs := []Leg{{
		PersonID: beaID,
		From:     []money.Money{{Currency: "USD", AmountMinor: -40}},
		To:       money.Money{Currency: "CAD", AmountMinor: -60},
	}}

	require.Equal(t, []Leg{{
		PersonID: alexID,
		From:     []money.Money{{Currency: "USD", AmountMinor: -40}},
		To:       money.Money{Currency: "CAD", AmountMinor: -60},
	}}, RenameLegsPerson(legs, beaID, alexID))
}
