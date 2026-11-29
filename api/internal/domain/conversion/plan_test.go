package conversion

import (
	"testing"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/stretchr/testify/require"
)

var (
	alexID = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID  = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	cyID   = uuid.MustParse("0195df03-b401-7000-8000-000000010003")
	deeID  = uuid.MustParse("0195df03-b401-7000-8000-000000010004")
)

func usdTable(quote string) fx.Rates {
	return fx.Rates{Base: "USD", Date: "2026-11-19", Quotes: map[money.Currency]string{"CAD": quote}}
}

func eurTable(quote string) fx.Rates {
	return fx.Rates{Base: "EUR", Date: "2026-11-18", Quotes: map[money.Currency]string{"CAD": quote}}
}

func TestPlanMovesEveryNetIntoTheTargetCurrency(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{
		"USD": {alexID: -1000, beaID: 1000},
	}
	planned, err := Plan(nets, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("1.35")})
	require.NoError(t, err)

	require.Equal(t, money.Currency("CAD"), planned.Target)
	require.Equal(t, Table{Base: "CAD", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.35"}}, planned.Table)
	require.Len(t, planned.Entries, 2)

	source := planned.Entries[0]
	require.Equal(t, money.Currency("USD"), source.Currency)
	require.Equal(t, int64(1000), source.Payers[0].PaidMinor)
	require.Equal(t, split.PersonID(alexID.String()), source.Payers[0].PersonID)
	require.Equal(t, int64(1000), source.Shares[0].OwedMinor)
	require.Equal(t, split.PersonID(beaID.String()), source.Shares[0].PersonID)

	target := planned.Entries[1]
	require.Equal(t, money.Currency("CAD"), target.Currency)
	require.Equal(t, int64(1350), target.Payers[0].PaidMinor)
	require.Equal(t, split.PersonID(beaID.String()), target.Payers[0].PersonID)
	require.Equal(t, int64(1350), target.Shares[0].OwedMinor)
	require.Equal(t, split.PersonID(alexID.String()), target.Shares[0].PersonID)

	require.Equal(t, []Leg{
		{PersonID: alexID, From: []money.Money{{Currency: "USD", AmountMinor: -1000}}, To: money.Money{Currency: "CAD", AmountMinor: -1350}},
		{PersonID: beaID, From: []money.Money{{Currency: "USD", AmountMinor: 1000}}, To: money.Money{Currency: "CAD", AmountMinor: 1350}},
	}, planned.Legs)
}

func TestPlanKeepsTheExistingTargetBalance(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{
		"USD": {alexID: -1000, beaID: 1000},
		"CAD": {alexID: 500, beaID: -500},
	}
	planned, err := Plan(nets, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("1.35")})
	require.NoError(t, err)
	require.Len(t, planned.Entries, 2)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: -850}, planned.Legs[0].To)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: 850}, planned.Legs[1].To)
}

func TestPlanConvertsEverySourceCurrency(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{
		"EUR": {alexID: 2000, beaID: -2000},
		"USD": {alexID: -1000, cyID: 1000},
	}
	planned, err := Plan(nets, "CAD", map[money.Currency]fx.Rates{
		"EUR": eurTable("1.5"),
		"USD": usdTable("1.35"),
	})
	require.NoError(t, err)
	require.Len(t, planned.Entries, 3)
	require.Equal(t, money.Currency("EUR"), planned.Entries[0].Currency)
	require.Equal(t, money.Currency("USD"), planned.Entries[1].Currency)
	require.Equal(t, money.Currency("CAD"), planned.Entries[2].Currency)
	require.Equal(t, "2026-11-19", planned.Table.Date)

	total := int64(0)
	for _, payer := range planned.Entries[2].Payers {
		total += payer.PaidMinor
	}
	owed := int64(0)
	for _, share := range planned.Entries[2].Shares {
		owed += share.OwedMinor
	}
	require.Equal(t, owed, total, "the converted entry is zero-sum")

	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: 3000 - 1350}, planned.Legs[0].To)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: -3000}, planned.Legs[1].To)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: 1350}, planned.Legs[2].To)
}

func TestPlanFixesRoundingWithTheLargestRemainder(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{
		"USD": {alexID: -1, beaID: -1, cyID: -1, deeID: 3},
	}
	planned, err := Plan(nets, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("0.25")})
	require.NoError(t, err)
	require.Len(t, planned.Entries, 2)

	converted := make(map[uuid.UUID]int64)
	for _, entry := range planned.Entries[1].Payers {
		converted[uuid.MustParse(string(entry.PersonID))] += entry.PaidMinor
	}
	for _, entry := range planned.Entries[1].Shares {
		converted[uuid.MustParse(string(entry.PersonID))] -= entry.OwedMinor
	}
	var sum int64
	for _, amount := range converted {
		sum += amount
	}
	require.Equal(t, int64(0), sum)
	require.Equal(t, int64(-1), converted[alexID], "the first person by id takes the rounding unit")
	require.Equal(t, int64(0), converted[beaID])
	require.Equal(t, int64(0), converted[cyID])
	require.Equal(t, int64(1), converted[deeID])
}

func TestPlanRoundsHalfAwayFromZero(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{
		"USD": {alexID: -2, beaID: 2},
	}
	planned, err := Plan(nets, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("0.25")})
	require.NoError(t, err)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: 1}, planned.Legs[1].To)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: -1}, planned.Legs[0].To)
}

func TestPlanRejectsNothingToConvert(t *testing.T) {
	t.Parallel()

	_, err := Plan(map[money.Currency]map[uuid.UUID]int64{"CAD": {alexID: 500, beaID: -500}}, "CAD", nil)
	require.ErrorIs(t, err, ErrNothingToConvert)

	_, err = Plan(map[money.Currency]map[uuid.UUID]int64{"USD": {alexID: 0}}, "CAD", nil)
	require.ErrorIs(t, err, ErrNothingToConvert)
}

func TestPlanRequiresEveryRate(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{
		"USD": {alexID: -1000, beaID: 1000},
	}
	_, err := Plan(nets, "CAD", nil)
	require.ErrorIs(t, err, fx.ErrRateNotFound)

	_, err = Plan(nets, "CAD", map[money.Currency]fx.Rates{"USD": {Base: "USD", Date: "2026-11-19", Quotes: map[money.Currency]string{}}})
	require.ErrorIs(t, err, fx.ErrRateNotFound)
}

func TestPlanRejectsAnInvalidTarget(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{"USD": {alexID: -1, beaID: 1}}
	_, err := Plan(nets, "cad", map[money.Currency]fx.Rates{"USD": usdTable("1.35")})
	require.ErrorIs(t, err, ErrInvalidTarget)
}

func TestPlanKeepsTheProvidersQuote(t *testing.T) {
	t.Parallel()

	nets := map[money.Currency]map[uuid.UUID]int64{"USD": {alexID: -3, beaID: 3}}
	planned, err := Plan(nets, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("0.3333")})
	require.NoError(t, err)
	require.Equal(t, "0.3333", planned.Table.Quotes["USD"])
}
