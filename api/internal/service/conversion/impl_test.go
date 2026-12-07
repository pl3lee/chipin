package conversion

import (
	"context"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	carolID = uuid.MustParse("0195df03-b401-7000-8000-000000010003")
	alexID  = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID   = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	groupID = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	testDay = time.Date(2026, 11, 20, 10, 0, 0, 0, time.UTC)
	alex    = domainuser.User{ID: alexID, Name: "Alex", DefaultCurrency: "USD"}
	bea     = domainuser.User{ID: beaID, Name: "Bea", DefaultCurrency: "USD"}
)

func newTestService(t *testing.T) (*ConversionServiceImpl, *LedgerEntryRepositoryMock, *ConversionRepositoryMock, *FXGatewayMock) {
	t.Helper()

	entries := NewLedgerEntryRepositoryMock(t)
	conversions := NewConversionRepositoryMock(t)
	gateway := NewFXGatewayMock(t)
	service := NewConversionService(entries, conversions, gateway)
	service.now = func() time.Time { return testDay }

	return service, entries, conversions, gateway
}

func testEntry(id string, group uuid.UUID, currency money.Currency, payers []split.Payer, shares []split.Share) domainbalance.Entry {
	return domainbalance.Entry{
		ID:       uuid.MustParse(id),
		GroupID:  group,
		Kind:     domainexpense.KindExpense,
		Category: domaincategory.Dining,
		Currency: currency,
		Date:     testDay,
		Payers:   payers,
		Shares:   shares,
	}
}

func payer(person uuid.UUID, amount int64) split.Payer {
	return split.Payer{PersonID: split.PersonID(person.String()), PaidMinor: amount}
}

func share(person uuid.UUID, amount int64) split.Share {
	return split.Share{PersonID: split.PersonID(person.String()), OwedMinor: amount}
}

func usdRates() domainfx.Rates {
	return domainfx.Rates{Base: "USD", Date: "2026-11-19", Quotes: map[money.Currency]string{"CAD": "1.5"}}
}

func eurUsdRates() domainfx.Rates {
	return domainfx.Rates{Base: "EUR", Date: "2026-11-18", Quotes: map[money.Currency]string{"USD": "1.5"}}
}

func eurRates() domainfx.Rates {
	return domainfx.Rates{Base: "EUR", Date: "2026-11-18", Quotes: map[money.Currency]string{"CAD": "2"}}
}

func TestPreviewGroupScope(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030001", groupID, "USD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(alexID, 500), share(beaID, 500)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("USD")).Return(usdRates(), nil).Once()
	entries.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{alex, bea}, nil)

	output, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	require.NoError(t, err)
	require.Equal(t, money.Currency("CAD"), output.Currency)
	require.Equal(t, "2026-11-19", output.RatesDate)
	require.Equal(t, []Leg{
		{Person: alex, From: []money.Money{{Currency: "USD", AmountMinor: 500}}, To: money.Money{Currency: "CAD", AmountMinor: 750}},
		{Person: bea, From: []money.Money{{Currency: "USD", AmountMinor: -500}}, To: money.Money{Currency: "CAD", AmountMinor: -750}},
	}, output.Legs)
}

func TestPreviewDirectScopeIgnoresGroupEntries(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetPerson(mock.Anything, beaID).Return(bea, nil)
	entries.EXPECT().ListFriends(mock.Anything, alexID).Return([]domainuser.User{bea}, nil)
	entries.EXPECT().ListEntriesForPerson(mock.Anything, alexID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030002", uuid.Nil, "EUR",
			[]split.Payer{payer(alexID, 400)}, []split.Share{share(alexID, 200), share(beaID, 200)}),
		testEntry("0195df03-b401-7000-8000-000000030003", groupID, "USD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(eurRates(), nil).Once()
	entries.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{alex, bea}, nil)

	output, err := service.Preview(context.Background(), Input{Actor: alex, PersonID: beaID, Currency: "CAD"})
	require.NoError(t, err)
	require.Equal(t, "2026-11-18", output.RatesDate)
	require.Equal(t, []Leg{
		{Person: alex, From: []money.Money{{Currency: "EUR", AmountMinor: 200}}, To: money.Money{Currency: "CAD", AmountMinor: 400}},
		{Person: bea, From: []money.Money{{Currency: "EUR", AmountMinor: -200}}, To: money.Money{Currency: "CAD", AmountMinor: -400}},
	}, output.Legs)
}

// TestPreviewDirectScopeKeepsTheOtherFriendsBalancesOut covers a friend with
// two direct balances: converting the one with bea must leave the one with carol
// in its own currency, including the edge a group-less expense splits three ways.
func TestPreviewDirectScopeKeepsTheOtherFriendsBalancesOut(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	carol := domainuser.User{ID: carolID, Name: "Carol", DefaultCurrency: "USD"}
	entries.EXPECT().GetPerson(mock.Anything, beaID).Return(bea, nil)
	entries.EXPECT().ListFriends(mock.Anything, alexID).Return([]domainuser.User{bea, carol}, nil)
	entries.EXPECT().ListEntriesForPerson(mock.Anything, alexID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030006", uuid.Nil, "EUR",
			[]split.Payer{payer(alexID, 400)}, []split.Share{share(alexID, 200), share(beaID, 200)}),
		testEntry("0195df03-b401-7000-8000-000000030007", uuid.Nil, "EUR",
			[]split.Payer{payer(alexID, 300)}, []split.Share{share(alexID, 100), share(beaID, 100), share(carolID, 100)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(eurUsdRates(), nil).Once()
	entries.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{alex, bea}, nil)

	output, err := service.Preview(context.Background(), Input{Actor: alex, PersonID: beaID, Currency: "USD"})
	require.NoError(t, err)
	require.Equal(t, []Leg{
		{Person: alex, From: []money.Money{{Currency: "EUR", AmountMinor: 300}}, To: money.Money{Currency: "USD", AmountMinor: 450}},
		{Person: bea, From: []money.Money{{Currency: "EUR", AmountMinor: -300}}, To: money.Money{Currency: "USD", AmountMinor: -450}},
	}, output.Legs)
}

func TestPreviewNamesTheCurrencyNoSourcePublishes(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030006", groupID, "TWD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("TWD")).
		Return(domainfx.Rates{}, domainfx.NoRateError{Currency: "TWD"}).Once()

	_, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	var noRate domainfx.NoRateError
	require.ErrorAs(t, err, &noRate)
	require.Equal(t, money.Currency("TWD"), noRate.Currency)
}

func TestPreviewNamesTheTargetCurrencyTheTableHasNoQuoteFor(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030007", groupID, "USD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("USD")).
		Return(domainfx.Rates{Base: "USD", Date: "2026-11-19", Quotes: map[money.Currency]string{"EUR": "0.9213"}}, nil).Once()

	_, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	var noRate domainfx.NoRateError
	require.ErrorAs(t, err, &noRate)
	require.Equal(t, money.Currency("CAD"), noRate.Currency)
}

func TestPreviewReportsTheOutageWhenTheFallbackCouldNotAnswer(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030009", groupID, "CAD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("CAD")).
		Return(domainfx.Rates{Base: "CAD", Date: "2026-11-27", Quotes: map[money.Currency]string{"EUR": "0.6407"}, Partial: true}, nil).Once()

	_, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "TWD"})
	var noRate domainfx.NoRateError
	require.NotErrorAs(t, err, &noRate)
	require.ErrorIs(t, err, domainfx.ErrRatesUnavailable)
}

func TestPreviewConvertsWithFrankfurterQuotesWhileTheFallbackIsDown(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-00000003000a", groupID, "CAD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("CAD")).
		Return(domainfx.Rates{Base: "CAD", Date: "2026-11-27", Quotes: map[money.Currency]string{"TWD": "23.14"}, Partial: true}, nil).Once()
	entries.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{alex, bea}, nil)

	output, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "TWD"})
	require.NoError(t, err)
	require.Equal(t, "2026-11-27", output.RatesDate)
	require.Equal(t, []Leg{
		{Person: alex, From: []money.Money{{Currency: "CAD", AmountMinor: 1000}}, To: money.Money{Currency: "TWD", AmountMinor: 23140}},
		{Person: bea, From: []money.Money{{Currency: "CAD", AmountMinor: -1000}}, To: money.Money{Currency: "TWD", AmountMinor: -23140}},
	}, output.Legs)
}

func TestPreviewReportsAGatewayOutage(t *testing.T) {
	t.Parallel()

	service, entries, _, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030008", groupID, "USD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("USD")).
		Return(domainfx.Rates{}, domainfx.ErrRatesUnavailable).Once()

	_, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	require.ErrorIs(t, err, domainfx.ErrRatesUnavailable)
}

func TestPreviewRejectsAnEmptyScope(t *testing.T) {
	t.Parallel()

	service, _, _, _ := newTestService(t)
	_, err := service.Preview(context.Background(), Input{Actor: alex, Currency: "CAD"})
	require.ErrorIs(t, err, domainconversion.ErrInvalidScope)

	_, err = service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, PersonID: beaID, Currency: "CAD"})
	require.ErrorIs(t, err, domainconversion.ErrInvalidScope)
}

func TestPreviewRequiresMembership(t *testing.T) {
	t.Parallel()

	service, entries, _, _ := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{bea}, nil)

	_, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}

func TestConvertRejectsNothingToConvert(t *testing.T) {
	t.Parallel()

	service, entries, _, _ := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030004", groupID, "CAD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(beaID, 1000)}),
	}, nil)

	_, err := service.Preview(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	require.ErrorIs(t, err, domainconversion.ErrNothingToConvert)
}

func TestCreateRecordsOneLegPerPairwiseDebt(t *testing.T) {
	t.Parallel()

	service, entries, conversions, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030005", groupID, "USD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(alexID, 500), share(beaID, 500)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("USD")).Return(usdRates(), nil).Once()
	var storedConversion domainconversion.Conversion
	var storedLegs []domainexpense.Expense
	var storedActivity domainactivity.NewActivity
	conversions.EXPECT().CreateConversion(mock.Anything, domainconversion.ScopeRef{Kind: domainconversion.ScopeGroup, GroupID: groupID}, mock.Anything).
		RunAndReturn(func(ctx context.Context, _ domainconversion.ScopeRef, build domainconversion.BuildFunc) (domainconversion.Conversion, error) {
			record, buildErr := build(ctx, entries)
			storedConversion = record.Conversion
			storedLegs = record.Legs
			storedActivity = record.Activity

			return record.Conversion, buildErr
		})
	entries.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{alex, bea}, nil)

	created, err := service.Create(context.Background(), Input{Actor: alex, GroupID: groupID, Currency: "CAD"})
	require.NoError(t, err)
	require.Len(t, storedLegs, 2)
	require.Equal(t, domainexpense.KindConversion, storedLegs[0].Kind)
	require.Equal(t, "Converted to CAD", storedLegs[0].Description)
	require.Equal(t, domaincategory.General, storedLegs[0].Category)
	require.Equal(t, groupID, storedLegs[0].GroupID)
	require.Equal(t, storedConversion.ID, storedLegs[0].ConversionID)
	require.Equal(t, storedLegs[1].ID, storedConversion.PrimaryExpenseID)
	require.Equal(t, money.Currency("CAD"), storedConversion.Target)
	require.Equal(t, domainconversion.ScopeGroup, storedConversion.Scope)
	require.Equal(t, domainactivity.KindCurrencyConverted, storedActivity.Kind)
	require.Equal(t, storedLegs[1].ID, storedActivity.ExpenseID)
	require.Equal(t, []uuid.UUID{alexID, beaID}, sortedRecipients(storedActivity.Recipients))
	require.Equal(t, "2026-11-19", created.RatesDate)
	require.Equal(t, alex, created.CreatedBy)
	require.Len(t, created.Legs, 2)
}

func TestCreateUsesTheRequestedDateOnEveryLegAtEitherEdge(t *testing.T) {
	t.Parallel()

	for _, requested := range []time.Time{
		time.Date(2026, 11, 19, 0, 0, 0, 0, time.UTC),
		time.Date(2026, 11, 21, 0, 0, 0, 0, time.UTC),
	} {
		legs := createGroupLegs(t, Input{Date: requested})
		require.Len(t, legs, 2)
		for _, leg := range legs {
			require.Equal(t, requested, leg.Date)
		}
	}
}

func TestCreateFallsBackToTheUTCDateWithoutADate(t *testing.T) {
	t.Parallel()

	legs := createGroupLegs(t, Input{})
	require.Len(t, legs, 2)
	for _, leg := range legs {
		require.Equal(t, time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC), leg.Date)
	}
}

func TestCreateRejectsADateTwoDaysOff(t *testing.T) {
	t.Parallel()

	service, _, _, _ := newTestService(t)
	_, err := service.Create(context.Background(), Input{
		Actor:    alex,
		GroupID:  groupID,
		Currency: "CAD",
		Date:     time.Date(2026, 11, 22, 0, 0, 0, 0, time.UTC),
	})
	require.ErrorIs(t, err, domainconversion.ErrInvalidDate)
}

func createGroupLegs(t *testing.T, input Input) []domainexpense.Expense {
	t.Helper()

	service, entries, conversions, gateway := newTestService(t)
	entries.EXPECT().GetGroup(mock.Anything, groupID).Return(domaingroup.Group{ID: groupID, Name: "Flat"}, nil)
	entries.EXPECT().ListGroupMembers(mock.Anything, groupID).Return([]domainuser.User{alex, bea}, nil)
	entries.EXPECT().ListEntriesByGroup(mock.Anything, groupID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030006", groupID, "USD",
			[]split.Payer{payer(alexID, 1000)}, []split.Share{share(alexID, 500), share(beaID, 500)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("USD")).Return(usdRates(), nil).Once()
	var legs []domainexpense.Expense
	conversions.EXPECT().CreateConversion(mock.Anything, mock.Anything, mock.Anything).
		RunAndReturn(func(ctx context.Context, _ domainconversion.ScopeRef, build domainconversion.BuildFunc) (domainconversion.Conversion, error) {
			record, buildErr := build(ctx, entries)
			legs = record.Legs

			return record.Conversion, buildErr
		})
	entries.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{alex, bea}, nil)
	input.Actor = alex
	input.GroupID = groupID
	input.Currency = "CAD"
	_, err := service.Create(context.Background(), input)
	require.NoError(t, err)

	return legs
}

func sortedRecipients(recipients []uuid.UUID) []uuid.UUID {
	sorted := append([]uuid.UUID(nil), recipients...)
	slices.SortFunc(sorted, func(a, b uuid.UUID) int {
		return strings.Compare(a.String(), b.String())
	})

	return sorted
}
