package conversion

import (
	"testing"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/fx"
	"github.com/pl3lee/chipin/api/internal/domain/ledger"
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

func debt(from, to uuid.UUID, currency money.Currency, amount int64) ledger.Debt {
	return ledger.Debt{
		From:        ledger.PersonID(from.String()),
		To:          ledger.PersonID(to.String()),
		Currency:    currency,
		AmountMinor: amount,
	}
}

func TestPlanMovesEveryNetIntoTheTargetCurrency(t *testing.T) {
	t.Parallel()

	planned, err := Plan([]ledger.Debt{debt(alexID, beaID, "USD", 1000)}, nil, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("1.35")})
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

// TestPlanReversesEveryPairwiseDebt covers the unsimplified case, where a
// person's balance does not say who owes whom: alex owes bea USD 10 and bea
// owes cy USD 10, so bea's net is zero and the source entries have to reverse
// both debts instead of pairing the nets.
func TestPlanReversesEveryPairwiseDebt(t *testing.T) {
	t.Parallel()

	planned, err := Plan([]ledger.Debt{
		debt(alexID, beaID, "USD", 1000),
		debt(beaID, cyID, "USD", 1000),
	}, nil, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("1.5")})
	require.NoError(t, err)

	require.Equal(t, []Entry{
		{
			Currency: "USD",
			Payers:   []split.Payer{{PersonID: split.PersonID(alexID.String()), PaidMinor: 1000}},
			Shares:   []split.Share{{PersonID: split.PersonID(beaID.String()), OwedMinor: 1000}},
		},
		{
			Currency: "USD",
			Payers:   []split.Payer{{PersonID: split.PersonID(beaID.String()), PaidMinor: 1000}},
			Shares:   []split.Share{{PersonID: split.PersonID(cyID.String()), OwedMinor: 1000}},
		},
		{
			Currency: "CAD",
			Payers:   []split.Payer{{PersonID: split.PersonID(cyID.String()), PaidMinor: 1500}},
			Shares:   []split.Share{{PersonID: split.PersonID(alexID.String()), OwedMinor: 1500}},
		},
	}, planned.Entries)
	require.Equal(t, []Leg{
		{PersonID: alexID, From: []money.Money{{Currency: "USD", AmountMinor: -1000}}, To: money.Money{Currency: "CAD", AmountMinor: -1500}},
		{PersonID: cyID, From: []money.Money{{Currency: "USD", AmountMinor: 1000}}, To: money.Money{Currency: "CAD", AmountMinor: 1500}},
	}, planned.Legs, "bea is in both source pairs but owes nothing either way")
}

func TestPlanKeepsTheExistingTargetBalance(t *testing.T) {
	t.Parallel()

	planned, err := Plan(
		[]ledger.Debt{debt(alexID, beaID, "USD", 1000)},
		map[uuid.UUID]int64{alexID: 500, beaID: -500},
		"CAD",
		map[money.Currency]fx.Rates{"USD": usdTable("1.35")},
	)
	require.NoError(t, err)
	require.Len(t, planned.Entries, 2)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: -850}, planned.Legs[0].To)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: 850}, planned.Legs[1].To)
	require.Equal(t, []money.Money{
		{Currency: "USD", AmountMinor: -1000},
		{Currency: "CAD", AmountMinor: 500},
	}, planned.Legs[0].From, "from lists the existing target balance last")
	require.Equal(t, []money.Money{
		{Currency: "USD", AmountMinor: 1000},
		{Currency: "CAD", AmountMinor: -500},
	}, planned.Legs[1].From)
}

func TestPlanLegFromPartsShareTheToSign(t *testing.T) {
	t.Parallel()

	// Alex owes Bea in both currencies: CAD 50.00 of debt and an existing
	// USD balance of -780.31, so every part of his leg is negative, like To.
	planned, err := Plan(
		[]ledger.Debt{debt(alexID, beaID, "CAD", 5000)},
		map[uuid.UUID]int64{alexID: -78031, beaID: 78031},
		"USD",
		map[money.Currency]fx.Rates{"CAD": {Base: "CAD", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "0.8"}}},
	)
	require.NoError(t, err)
	require.Len(t, planned.Legs, 2)

	for _, leg := range planned.Legs {
		for _, part := range leg.From {
			require.Equal(
				t, leg.To.AmountMinor < 0, part.AmountMinor < 0,
				"%s part of leg %s shares the sign of to %d", part.Currency, leg.PersonID, leg.To.AmountMinor,
			)
		}
	}

	alex := planned.Legs[0]
	require.Equal(t, alexID, alex.PersonID)
	require.Equal(t, []money.Money{
		{Currency: "CAD", AmountMinor: -5000},
		{Currency: "USD", AmountMinor: -78031},
	}, alex.From)
	// The source part converted at the plan rate (0.8) plus the target part
	// is the resulting balance.
	require.Equal(t, int64(-4000-78031), alex.To.AmountMinor)
}

func TestPlanConvertsEverySourceCurrency(t *testing.T) {
	t.Parallel()

	planned, err := Plan([]ledger.Debt{
		debt(beaID, alexID, "EUR", 2000),
		debt(alexID, cyID, "USD", 1000),
	}, nil, "CAD", map[money.Currency]fx.Rates{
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

	planned, err := Plan([]ledger.Debt{
		debt(alexID, deeID, "USD", 1),
		debt(beaID, deeID, "USD", 1),
		debt(cyID, deeID, "USD", 1),
	}, nil, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("0.25")})
	require.NoError(t, err)
	require.Len(t, planned.Entries, 4)

	converted := make(map[uuid.UUID]int64)
	for _, entry := range planned.Entries[3].Payers {
		converted[uuid.MustParse(string(entry.PersonID))] += entry.PaidMinor
	}
	for _, entry := range planned.Entries[3].Shares {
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

	planned, err := Plan([]ledger.Debt{debt(alexID, beaID, "USD", 2)}, nil, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("0.25")})
	require.NoError(t, err)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: 1}, planned.Legs[1].To)
	require.Equal(t, money.Money{Currency: "CAD", AmountMinor: -1}, planned.Legs[0].To)
}

func TestPlanRejectsNothingToConvert(t *testing.T) {
	t.Parallel()

	_, err := Plan(nil, nil, "CAD", nil)
	require.ErrorIs(t, err, ErrNothingToConvert)

	_, err = Plan([]ledger.Debt{debt(alexID, beaID, "CAD", 500)}, nil, "CAD", nil)
	require.ErrorIs(t, err, ErrNothingToConvert)
}

func TestPlanRequiresEveryRate(t *testing.T) {
	t.Parallel()

	debts := []ledger.Debt{debt(alexID, beaID, "USD", 1000)}
	_, err := Plan(debts, nil, "CAD", nil)
	require.ErrorIs(t, err, fx.ErrRateNotFound)

	_, err = Plan(debts, nil, "CAD", map[money.Currency]fx.Rates{"USD": {Base: "USD", Date: "2026-11-19", Quotes: map[money.Currency]string{}}})
	require.ErrorIs(t, err, fx.ErrRateNotFound)
}

func TestPlanRejectsAnInvalidTarget(t *testing.T) {
	t.Parallel()

	_, err := Plan([]ledger.Debt{debt(alexID, beaID, "USD", 1)}, nil, "cad", map[money.Currency]fx.Rates{"USD": usdTable("1.35")})
	require.ErrorIs(t, err, ErrInvalidTarget)
}

func TestPlanKeepsTheProvidersQuote(t *testing.T) {
	t.Parallel()

	planned, err := Plan([]ledger.Debt{debt(alexID, beaID, "USD", 3)}, nil, "CAD", map[money.Currency]fx.Rates{"USD": usdTable("0.3333")})
	require.NoError(t, err)
	require.Equal(t, "0.3333", planned.Table.Quotes["USD"])
}
