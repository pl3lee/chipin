package balance

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/pl3lee/chipin/api/internal/service/rates"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID     = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID    = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	cyID     = uuid.MustParse("0195df03-b401-7000-8000-000000010003")
	deeID    = uuid.MustParse("0195df03-b401-7000-8000-000000010004")
	flatID   = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	lisbonID = uuid.MustParse("0195df03-b401-7000-8000-000000020002")
	testDate = time.Date(2026, 11, 19, 0, 0, 0, 0, time.UTC)
)

func testUser(id uuid.UUID, name string) domainuser.User {
	return domainuser.User{ID: id, Name: name, HasIdentity: true, DefaultCurrency: "USD"}
}

func testEntry(id string, groupID uuid.UUID, kind domainexpense.Kind, currency money.Currency, date time.Time, payers []split.Payer, shares []split.Share) domainbalance.Entry {
	return domainbalance.Entry{
		ID:       uuid.MustParse(id),
		GroupID:  groupID,
		Kind:     kind,
		Category: category.General,
		Currency: currency,
		Date:     date,
		Payers:   payers,
		Shares:   shares,
	}
}

func payer(id uuid.UUID, amount int64) split.Payer {
	return split.Payer{PersonID: split.PersonID(id.String()), PaidMinor: amount}
}

func share(id uuid.UUID, amount int64) split.Share {
	return split.Share{PersonID: split.PersonID(id.String()), OwedMinor: amount}
}

func newTestService(t *testing.T) (*BalanceServiceImpl, *LedgerEntryRepositoryMock, *FXGatewayMock) {
	t.Helper()

	repository := NewLedgerEntryRepositoryMock(t)
	gateway := NewFXGatewayMock(t)
	service := NewBalanceService(repository, gateway)
	service.now = func() time.Time { return testDate }
	return service, repository, gateway
}

func groupFixture() []domaingroup.Group {
	return []domaingroup.Group{
		{ID: flatID, Name: "Flat", DefaultCurrency: "USD", SimplifyDebts: true},
		{ID: lisbonID, Name: "Lisbon", DefaultCurrency: "EUR", SimplifyDebts: false},
	}
}

func dashboardEntries() []domainbalance.Entry {
	return []domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030001", flatID, domainexpense.KindExpense, "USD", testDate.AddDate(0, 0, -3),
			[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 5000), share(beaID, 5000)}),
		testEntry("0195df03-b401-7000-8000-000000030002", uuid.Nil, domainexpense.KindExpense, "USD", testDate.AddDate(0, 0, -2),
			[]split.Payer{payer(beaID, 3000)}, []split.Share{share(meID, 3000)}),
		testEntry("0195df03-b401-7000-8000-000000030003", lisbonID, domainexpense.KindExpense, "EUR", testDate.AddDate(0, 0, -1),
			[]split.Payer{payer(meID, 6000)}, []split.Share{share(meID, 2000), share(cyID, 4000)}),
	}
}

func expectDashboard(t *testing.T, repository *LedgerEntryRepositoryMock) {
	t.Helper()

	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return(dashboardEntries(), nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)
	repository.EXPECT().ListFriends(mock.Anything, meID).Return([]domainuser.User{
		testUser(beaID, "Bea"),
		testUser(cyID, "Cy"),
		testUser(deeID, "Dee"),
	}, nil)
}

func TestGetBalances(t *testing.T) {
	t.Parallel()

	service, repository, gateway := newTestService(t)
	expectDashboard(t, repository)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.1"},
	}, nil)

	output, err := service.GetBalances(context.Background(), BalancesInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)

	expected := BalancesOutput{
		Totals: []CurrencyTotal{
			{Currency: "EUR", OwedToMeMinor: 4000, IOweMinor: 0, NetMinor: 4000},
			{Currency: "USD", OwedToMeMinor: 2000, IOweMinor: 0, NetMinor: 2000},
		},
		Converted: &ConvertedTotal{
			Currency: "USD", OwedToMeMinor: 6400, IOweMinor: 0, NetMinor: 6400, RatesDate: "2026-11-19",
		},
		Friends: []PersonBalances{
			{
				Person:   testUser(beaID, "Bea"),
				Balances: []money.Money{{Currency: "USD", AmountMinor: 2000}},
				Groups: []GroupBalanceLine{
					{GroupID: flatID, GroupName: "Flat", Balances: []money.Money{{Currency: "USD", AmountMinor: 5000}}},
				},
				Direct: []money.Money{{Currency: "USD", AmountMinor: -3000}},
			},
			{
				Person:    testUser(cyID, "Cy"),
				Balances:  []money.Money{{Currency: "EUR", AmountMinor: 4000}},
				Converted: &ConvertedBalances{Currency: "USD", AmountMinor: 4400, RatesDate: "2026-11-19"},
				Groups: []GroupBalanceLine{
					{GroupID: lisbonID, GroupName: "Lisbon", Balances: []money.Money{{Currency: "EUR", AmountMinor: 4000}}},
				},
				Direct: []money.Money{},
			},
			{
				Person:   testUser(deeID, "Dee"),
				Balances: []money.Money{},
				Groups:   []GroupBalanceLine{},
				Direct:   []money.Money{},
			},
		},
		Groups: []GroupPosition{
			{GroupID: flatID, Balances: []money.Money{{Currency: "USD", AmountMinor: 5000}}},
			{
				GroupID:   lisbonID,
				Balances:  []money.Money{{Currency: "EUR", AmountMinor: 4000}},
				Converted: &ConvertedBalances{Currency: "USD", AmountMinor: 4400, RatesDate: "2026-11-19"},
			},
		},
	}
	require.Empty(t, cmp.Diff(expected, output))
}

func TestGetBalancesReturnsConvertedNullWhenFXRatesFail(t *testing.T) {
	t.Parallel()

	service, repository, gateway := newTestService(t)
	expectDashboard(t, repository)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{}, domainfx.ErrRatesUnavailable)

	output, err := service.GetBalances(context.Background(), BalancesInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)
	require.Nil(t, output.Converted)
	require.Len(t, output.Totals, 2)
	require.Len(t, output.Friends, 3)
}

func TestGetBalancesWithoutForeignCurrencySkipsTheGateway(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030011", flatID, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 5000), share(beaID, 5000)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)
	repository.EXPECT().ListFriends(mock.Anything, meID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)

	output, err := service.GetBalances(context.Background(), BalancesInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)
	require.Empty(t, cmp.Diff(&ConvertedTotal{
		Currency: "USD", OwedToMeMinor: 5000, IOweMinor: 0, NetMinor: 5000, RatesDate: "2026-11-19",
	}, output.Converted))
}

func TestGetGroupBalances(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030021", flatID, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(meID, 9000)}, []split.Share{share(meID, 3000), share(beaID, 3000), share(cyID, 3000)}),
	}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"), testUser(cyID, "Cy"),
	}, nil)

	output, err := service.GetGroupBalances(context.Background(), GroupBalancesInput{GroupID: flatID, ViewerID: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)

	expected := GroupBalancesOutput{
		Members: []MemberBalances{
			{Person: testUser(meID, "Alex"), Balances: []money.Money{{Currency: "USD", AmountMinor: 6000}}},
			{Person: testUser(beaID, "Bea"), Balances: []money.Money{{Currency: "USD", AmountMinor: -3000}}},
			{Person: testUser(cyID, "Cy"), Balances: []money.Money{{Currency: "USD", AmountMinor: -3000}}},
		},
		Debts: []Debt{
			{From: testUser(beaID, "Bea"), To: testUser(meID, "Alex"), Currency: "USD", AmountMinor: 3000},
			{From: testUser(cyID, "Cy"), To: testUser(meID, "Alex"), Currency: "USD", AmountMinor: 3000},
		},
		Simplified: true,
	}
	require.Empty(t, cmp.Diff(expected, output))
}

func TestGetGroupBalancesKeepsPairwiseDebtsWhenNotSimplified(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	group := groupFixture()[1]
	group.SimplifyDebts = false
	repository.EXPECT().GetGroup(mock.Anything, lisbonID).Return(group, nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, lisbonID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030022", lisbonID, domainexpense.KindExpense, "EUR", testDate,
			[]split.Payer{payer(beaID, 9000)}, []split.Share{share(meID, 3000), share(cyID, 6000)}),
	}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, lisbonID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"), testUser(cyID, "Cy"),
	}, nil)

	output, err := service.GetGroupBalances(context.Background(), GroupBalancesInput{GroupID: lisbonID, ViewerID: meID, DefaultCurrency: "EUR"})
	require.NoError(t, err)

	expected := GroupBalancesOutput{
		Members: []MemberBalances{
			{Person: testUser(meID, "Alex"), Balances: []money.Money{{Currency: "EUR", AmountMinor: -3000}}},
			{Person: testUser(beaID, "Bea"), Balances: []money.Money{{Currency: "EUR", AmountMinor: 9000}}},
			{Person: testUser(cyID, "Cy"), Balances: []money.Money{{Currency: "EUR", AmountMinor: -6000}}},
		},
		Debts: []Debt{
			{From: testUser(meID, "Alex"), To: testUser(beaID, "Bea"), Currency: "EUR", AmountMinor: 3000},
			{From: testUser(cyID, "Cy"), To: testUser(beaID, "Bea"), Currency: "EUR", AmountMinor: 6000},
		},
		Simplified: false,
	}
	require.Empty(t, cmp.Diff(expected, output))
}

func TestGetGroupBalancesSimplifyOverride(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	group := groupFixture()[1]
	group.SimplifyDebts = false
	repository.EXPECT().GetGroup(mock.Anything, lisbonID).Return(group, nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, lisbonID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030023", lisbonID, domainexpense.KindExpense, "EUR", testDate,
			[]split.Payer{payer(beaID, 2000)}, []split.Share{share(meID, 2000)}),
		testEntry("0195df03-b401-7000-8000-000000030024", lisbonID, domainexpense.KindExpense, "EUR", testDate,
			[]split.Payer{payer(cyID, 2000)}, []split.Share{share(beaID, 2000)}),
	}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, lisbonID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"), testUser(cyID, "Cy"),
	}, nil)

	simplify := true
	output, err := service.GetGroupBalances(context.Background(), GroupBalancesInput{GroupID: lisbonID, ViewerID: meID, DefaultCurrency: "EUR", SimplifyDebts: &simplify})
	require.NoError(t, err)
	require.True(t, output.Simplified)
	require.Empty(t, cmp.Diff([]Debt{
		{From: testUser(meID, "Alex"), To: testUser(cyID, "Cy"), Currency: "EUR", AmountMinor: 2000},
	}, output.Debts))
}

func TestGetGroupBalancesHidesGroupsTheViewerIsNotIn(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return(nil, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)

	_, err := service.GetGroupBalances(context.Background(), GroupBalancesInput{GroupID: flatID, ViewerID: meID, DefaultCurrency: "USD"})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}

func TestGetFriendBalance(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetPerson(mock.Anything, beaID).Return(testUser(beaID, "Bea"), nil)
	repository.EXPECT().ListFriends(mock.Anything, meID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030031", flatID, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(meID, 5000)}, []split.Share{share(meID, 2500), share(beaID, 2500)}),
		testEntry("0195df03-b401-7000-8000-000000030032", uuid.Nil, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(beaID, 1000)}, []split.Share{share(meID, 1000)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)

	output, err := service.GetFriendBalance(context.Background(), FriendBalanceInput{Me: meID, Other: beaID, DefaultCurrency: "USD"})
	require.NoError(t, err)

	expected := FriendBalanceOutput{
		Person:   testUser(beaID, "Bea"),
		Balances: []money.Money{{Currency: "USD", AmountMinor: 1500}},
		Groups: []GroupBalanceLine{
			{GroupID: flatID, GroupName: "Flat", Balances: []money.Money{{Currency: "USD", AmountMinor: 2500}}},
		},
		Direct: []money.Money{{Currency: "USD", AmountMinor: -1000}},
	}
	require.Empty(t, cmp.Diff(expected, output))
}

func TestGetFriendBalanceRequiresAFriend(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetPerson(mock.Anything, deeID).Return(testUser(deeID, "Dee"), nil)
	repository.EXPECT().ListFriends(mock.Anything, meID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)

	_, err := service.GetFriendBalance(context.Background(), FriendBalanceInput{Me: meID, Other: deeID, DefaultCurrency: "USD"})
	require.ErrorIs(t, err, domainuser.ErrUserNotFound)
}

func TestGetSettleUpAcrossGroupsAndDirectEntries(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030041", flatID, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 5000), share(beaID, 5000)}),
		testEntry("0195df03-b401-7000-8000-000000030042", uuid.Nil, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(beaID, 3000)}, []split.Share{share(meID, 3000)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)
	repository.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"),
	}, nil)

	output, err := service.GetSettleUp(context.Background(), SettleUpInput{Me: meID})
	require.NoError(t, err)

	flat := flatID
	expected := []Suggestion{
		{From: testUser(beaID, "Bea"), To: testUser(meID, "Alex"), Currency: "USD", AmountMinor: 5000, GroupID: &flat},
		{From: testUser(meID, "Alex"), To: testUser(beaID, "Bea"), Currency: "USD", AmountMinor: 3000, GroupID: nil},
	}
	require.Empty(t, cmp.Diff(expected, output.Suggestions))
}

func TestGetSettleUpInOneGroup(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030051", flatID, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 5000), share(beaID, 5000)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"),
	}, nil)
	repository.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"),
	}, nil)

	output, err := service.GetSettleUp(context.Background(), SettleUpInput{Me: meID, GroupID: flatID})
	require.NoError(t, err)

	flat := flatID
	expected := []Suggestion{
		{From: testUser(beaID, "Bea"), To: testUser(meID, "Alex"), Currency: "USD", AmountMinor: 5000, GroupID: &flat},
	}
	require.Empty(t, cmp.Diff(expected, output.Suggestions))
}

func TestGetSettleUpFiltersToOnePerson(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030061", flatID, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 5000), share(beaID, 5000)}),
		testEntry("0195df03-b401-7000-8000-000000030062", uuid.Nil, domainexpense.KindExpense, "USD", testDate,
			[]split.Payer{payer(cyID, 3000)}, []split.Share{share(meID, 3000)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)
	repository.EXPECT().ListPersons(mock.Anything, mock.Anything).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(cyID, "Cy"),
	}, nil)

	output, err := service.GetSettleUp(context.Background(), SettleUpInput{Me: meID, PersonID: cyID})
	require.NoError(t, err)
	require.Len(t, output.Suggestions, 1)
	require.Equal(t, meID, output.Suggestions[0].From.ID)
	require.Equal(t, cyID, output.Suggestions[0].To.ID)
	require.Nil(t, output.Suggestions[0].GroupID)
}

func TestGetSettleUpHidesGroupsTheViewerIsNotIn(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return(nil, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(nil, nil)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)

	_, err := service.GetSettleUp(context.Background(), SettleUpInput{Me: meID, GroupID: flatID})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}

func TestSettledChecks(t *testing.T) {
	t.Parallel()

	settledEntry := testEntry("0195df03-b401-7000-8000-000000030071", flatID, domainexpense.KindExpense, "USD", testDate,
		[]split.Payer{payer(meID, 5000), payer(beaID, 5000)}, []split.Share{share(meID, 5000), share(beaID, 5000)})
	openEntry := testEntry("0195df03-b401-7000-8000-000000030072", flatID, domainexpense.KindExpense, "USD", testDate,
		[]split.Payer{payer(meID, 5000)}, []split.Share{share(meID, 2000), share(beaID, 3000)})

	t.Run("group member settled when their net is zero", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
		repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{settledEntry}, nil)

		settled, err := service.IsGroupMemberSettled(context.Background(), flatID, beaID)
		require.NoError(t, err)
		require.True(t, settled)
	})

	t.Run("group member not settled when their net is not zero", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
		repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{openEntry}, nil)

		settled, err := service.IsGroupMemberSettled(context.Background(), flatID, beaID)
		require.NoError(t, err)
		require.False(t, settled)
	})

	t.Run("group settled only when every net is zero", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
		repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{settledEntry}, nil)

		settled, err := service.IsGroupSettled(context.Background(), flatID)
		require.NoError(t, err)
		require.True(t, settled)
	})

	t.Run("group not settled", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().GetGroup(mock.Anything, flatID).Return(groupFixture()[0], nil)
		repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{openEntry}, nil)

		settled, err := service.IsGroupSettled(context.Background(), flatID)
		require.NoError(t, err)
		require.False(t, settled)
	})

	t.Run("friend settled when the friend balance is zero", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{settledEntry}, nil)
		repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)

		settled, err := service.IsFriendSettled(context.Background(), meID, beaID)
		require.NoError(t, err)
		require.True(t, settled)
	})

	t.Run("friend not settled", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{openEntry}, nil)
		repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)

		settled, err := service.IsFriendSettled(context.Background(), meID, beaID)
		require.NoError(t, err)
		require.False(t, settled)
	})

	t.Run("settled checks report missing groups", func(t *testing.T) {
		t.Parallel()

		service, repository, _ := newTestService(t)
		repository.EXPECT().GetGroup(mock.Anything, flatID).Return(domaingroup.Group{}, domaingroup.ErrGroupNotFound)

		_, err := service.IsGroupMemberSettled(context.Background(), flatID, beaID)
		require.True(t, errors.Is(err, domaingroup.ErrGroupNotFound))
	})
}

func TestConvertedRowNeedsAnotherCurrency(t *testing.T) {
	t.Parallel()

	service, _, gateway := newTestService(t)
	cache := rates.NewCache(gateway)

	require.Nil(t, convertedRow(context.Background(), cache, "USD", nil))
	require.Nil(t, convertedRow(context.Background(), cache, "USD", []money.Money{{Currency: "USD", AmountMinor: 500}}))
	require.Nil(t, convertedRow(context.Background(), cache, "", []money.Money{{Currency: "EUR", AmountMinor: 500}}))
	require.Nil(t, convertedRow(context.Background(), rates.NewCache(nil), "USD", []money.Money{{Currency: "EUR", AmountMinor: 500}}))

	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.1"},
	}, nil).Once()
	converted := convertedRow(context.Background(), cache, "USD", []money.Money{
		{Currency: "EUR", AmountMinor: 3000},
		{Currency: "USD", AmountMinor: 1000},
	})
	require.Equal(t, &ConvertedBalances{Currency: "USD", AmountMinor: 4300, RatesDate: "2026-11-19"}, converted)
	require.NotNil(t, service)
}

func TestConvertedRowIsNullWhenRatesFail(t *testing.T) {
	t.Parallel()

	_, _, gateway := newTestService(t)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{}, domainfx.ErrRatesUnavailable)

	converted := convertedRow(context.Background(), rates.NewCache(gateway), "USD", []money.Money{{Currency: "EUR", AmountMinor: 3000}})
	require.Nil(t, converted)
}

func TestGetBalancesFetchesEachRateTableOnce(t *testing.T) {
	t.Parallel()

	service, repository, gateway := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030081", flatID, domainexpense.KindExpense, "EUR", testDate,
			[]split.Payer{payer(meID, 2000)}, []split.Share{share(meID, 1000), share(beaID, 500), share(cyID, 500)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return([]domaingroup.Group{groupFixture()[0]}, nil)
	repository.EXPECT().ListFriends(mock.Anything, meID).Return([]domainuser.User{
		testUser(beaID, "Bea"), testUser(cyID, "Cy"),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.1"},
	}, nil).Once()

	output, err := service.GetBalances(context.Background(), BalancesInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)
	require.Equal(t, &ConvertedBalances{Currency: "USD", AmountMinor: 550, RatesDate: "2026-11-19"}, output.Friends[0].Converted)
	require.Equal(t, &ConvertedBalances{Currency: "USD", AmountMinor: 550, RatesDate: "2026-11-19"}, output.Friends[1].Converted)
	require.Equal(t, &ConvertedBalances{Currency: "USD", AmountMinor: 1100, RatesDate: "2026-11-19"}, output.Groups[0].Converted)
}

func TestGetFriendBalanceConvertsTheGroupLines(t *testing.T) {
	t.Parallel()

	service, repository, gateway := newTestService(t)
	repository.EXPECT().GetPerson(mock.Anything, beaID).Return(testUser(beaID, "Bea"), nil)
	repository.EXPECT().ListFriends(mock.Anything, meID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030091", lisbonID, domainexpense.KindExpense, "EUR", testDate,
			[]split.Payer{payer(meID, 2000)}, []split.Share{share(meID, 1000), share(beaID, 1000)}),
	}, nil)
	repository.EXPECT().ListGroupsForPerson(mock.Anything, meID).Return(groupFixture(), nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.1"},
	}, nil).Once()

	output, err := service.GetFriendBalance(context.Background(), FriendBalanceInput{Me: meID, Other: beaID, DefaultCurrency: "USD"})
	require.NoError(t, err)
	require.Equal(t, &ConvertedBalances{Currency: "USD", AmountMinor: 1100, RatesDate: "2026-11-19"}, output.Converted)
	require.Len(t, output.Groups, 1)
	require.Equal(t, &ConvertedBalances{Currency: "USD", AmountMinor: 1100, RatesDate: "2026-11-19"}, output.Groups[0].Converted)
}
