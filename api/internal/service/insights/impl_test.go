package insights

import (
	"context"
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
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID     = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	beaID    = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	cyID     = uuid.MustParse("0195df03-b401-7000-8000-000000010003")
	flatID   = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	nowDate  = time.Date(2026, 11, 19, 15, 20, 0, 0, time.UTC)
	november = time.Date(2026, 11, 5, 0, 0, 0, 0, time.UTC)
	october  = time.Date(2026, 10, 10, 0, 0, 0, 0, time.UTC)
	lastYear = time.Date(2025, 1, 10, 0, 0, 0, 0, time.UTC)
)

func testUser(id uuid.UUID, name string) domainuser.User {
	return domainuser.User{ID: id, Name: name, HasIdentity: true, DefaultCurrency: "USD"}
}

func testEntry(id string, groupID uuid.UUID, kind domainexpense.Kind, entryCategory category.ID, currency money.Currency, date time.Time, payers []split.Payer, shares []split.Share) domainbalance.Entry {
	return domainbalance.Entry{
		ID:       uuid.MustParse(id),
		GroupID:  groupID,
		Kind:     kind,
		Category: entryCategory,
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

func newTestService(t *testing.T) (*InsightsServiceImpl, *LedgerEntryRepositoryMock, *FXGatewayMock) {
	t.Helper()

	repository := NewLedgerEntryRepositoryMock(t)
	gateway := NewFXGatewayMock(t)
	service := NewInsightsService(repository, gateway)
	service.now = func() time.Time { return nowDate }
	return service, repository, gateway
}

func TestGetInsightsAggregatesMyShareAndPayments(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	novemberID := uuid.MustParse("0195df03-b401-7000-8000-000000030001")
	octoberID := uuid.MustParse("0195df03-b401-7000-8000-000000030002")
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry(novemberID.String(), flatID, domainexpense.KindExpense, category.Dining, "USD", november,
			[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 4000), share(beaID, 6000)}),
		testEntry(octoberID.String(), uuid.Nil, domainexpense.KindExpense, category.General, "USD", october,
			[]split.Payer{payer(beaID, 3000)}, []split.Share{share(meID, 3000)}),
		testEntry("0195df03-b401-7000-8000-000000030003", flatID, domainexpense.KindPayment, category.Payment, "USD", november,
			[]split.Payer{payer(meID, 2000)}, []split.Share{share(beaID, 2000)}),
		testEntry("0195df03-b401-7000-8000-000000030004", flatID, domainexpense.KindExpense, category.General, "USD", lastYear,
			[]split.Payer{payer(meID, 5000)}, []split.Share{share(meID, 5000)}),
	}, nil)
	repository.EXPECT().ListExpenseRecords(mock.Anything, meID, []uuid.UUID{novemberID, octoberID}).Return([]domainexpense.Expense{
		{
			ID: novemberID, Description: "Dinner",
			Payers: []domainexpense.Payer{{Person: testUser(meID, "Alex"), PaidMinor: 10000}},
			Shares: []domainexpense.Share{{Person: testUser(meID, "Alex"), OwedMinor: 4000}},
		},
		{ID: octoberID, Description: "Groceries"},
	}, nil)

	output, err := service.GetInsights(context.Background(), InsightsInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)

	expected := InsightsOutput{
		Currency:     "USD",
		Approximate:  false,
		MyShareMinor: 7000,
		PaidMinor:    10000,
		ByCategory: []CategoryAmount{
			{Category: category.Dining, AmountMinor: 4000},
			{Category: category.General, AmountMinor: 3000},
		},
		ByMonth: []MonthAmount{
			{Month: "2025-12"}, {Month: "2026-01"}, {Month: "2026-02"}, {Month: "2026-03"},
			{Month: "2026-04"}, {Month: "2026-05"}, {Month: "2026-06"}, {Month: "2026-07"},
			{Month: "2026-08"}, {Month: "2026-09"},
			{Month: "2026-10", MyShareMinor: 3000},
			{Month: "2026-11", MyShareMinor: 4000, PaidMinor: 10000},
		},
		TopExpenses: []domainexpense.Expense{
			{
				ID: novemberID, Description: "Dinner",
				Payers:        []domainexpense.Payer{{Person: testUser(meID, "Alex"), PaidMinor: 10000}},
				Shares:        []domainexpense.Share{{Person: testUser(meID, "Alex"), OwedMinor: 4000}},
				MyEffectMinor: 6000,
			},
			{ID: octoberID, Description: "Groceries"},
		},
	}
	require.Empty(t, cmp.Diff(expected, output))
}

func TestGetInsightsConvertsForeignCurrencies(t *testing.T) {
	t.Parallel()

	service, repository, gateway := newTestService(t)
	euroID := uuid.MustParse("0195df03-b401-7000-8000-000000030011")
	dollarID := uuid.MustParse("0195df03-b401-7000-8000-000000030012")
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry(euroID.String(), flatID, domainexpense.KindExpense, category.Lodging, "EUR", november,
			[]split.Payer{payer(beaID, 5000)}, []split.Share{share(meID, 5000)}),
		testEntry(dollarID.String(), uuid.Nil, domainexpense.KindExpense, category.General, "USD", october,
			[]split.Payer{payer(meID, 1000)}, []split.Share{share(meID, 5500)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.2"},
	}, nil)
	repository.EXPECT().ListExpenseRecords(mock.Anything, mock.Anything, mock.Anything).Return([]domainexpense.Expense{{ID: euroID}, {ID: dollarID}}, nil)

	output, err := service.GetInsights(context.Background(), InsightsInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)

	require.True(t, output.Approximate)
	require.Equal(t, "2026-11-19", output.RatesDate)
	require.Equal(t, int64(11500), output.MyShareMinor)
	require.Equal(t, int64(1000), output.PaidMinor)
	require.Empty(t, cmp.Diff([]CategoryAmount{
		{Category: category.Lodging, AmountMinor: 6000},
		{Category: category.General, AmountMinor: 5500},
	}, output.ByCategory))
	require.Empty(t, cmp.Diff([]domainexpense.Expense{{ID: euroID}, {ID: dollarID}}, output.TopExpenses))
}

func TestGetInsightsRatesDateOnlyFromMyShare(t *testing.T) {
	t.Parallel()

	service, repository, gateway := newTestService(t)
	euroPaidID := uuid.MustParse("0195df03-b401-7000-8000-000000030051")
	dollarShareID := uuid.MustParse("0195df03-b401-7000-8000-000000030052")
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry(euroPaidID.String(), flatID, domainexpense.KindExpense, category.General, "EUR", november,
			[]split.Payer{payer(meID, 5000)}, []split.Share{share(beaID, 5000)}),
		testEntry(dollarShareID.String(), uuid.Nil, domainexpense.KindExpense, category.General, "USD", october,
			[]split.Payer{payer(beaID, 1000)}, []split.Share{share(meID, 1000)}),
	}, nil)
	gateway.EXPECT().GetRates(mock.Anything, money.Currency("EUR")).Return(domainfx.Rates{
		Base: "EUR", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "1.2"},
	}, nil)
	repository.EXPECT().ListExpenseRecords(mock.Anything, mock.Anything, mock.Anything).Return([]domainexpense.Expense{{ID: dollarShareID}}, nil)

	output, err := service.GetInsights(context.Background(), InsightsInput{Me: meID, DefaultCurrency: "USD"})
	require.NoError(t, err)
	require.Equal(t, int64(1000), output.MyShareMinor)
	require.Equal(t, int64(6000), output.PaidMinor)
	require.Empty(t, output.RatesDate)
}

func TestGetInsightsLeavesOutUnconvertibleCurrencies(t *testing.T) {
	t.Parallel()

	usdID := uuid.MustParse("0195df03-b401-7000-8000-000000030041")
	failingID := uuid.MustParse("0195df03-b401-7000-8000-000000030042")
	gbpID := uuid.MustParse("0195df03-b401-7000-8000-000000030043")

	emptyMonths := func() []MonthAmount {
		months := make([]MonthAmount, 0, 12)
		for _, month := range []string{"2025-12", "2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11"} {
			months = append(months, MonthAmount{Month: month})
		}
		return months
	}

	tests := []struct {
		name            string
		failingCurrency money.Currency
		gatewayErr      error
		convertible     bool
		octShare        int64
		novShare        int64
		novPaid         int64
		want            InsightsOutput
	}{
		{
			name:            "no rate for a currency leaves it out",
			failingCurrency: "XXX",
			gatewayErr:      domainfx.NoRateError{Currency: "XXX"},
			convertible:     true,
			octShare:        2000,
			novShare:        4000,
			novPaid:         10000,
			want: InsightsOutput{
				Currency:          "USD",
				Approximate:       true,
				RatesDate:         "2026-11-19",
				LeftOutCurrencies: []money.Currency{"XXX"},
				MyShareMinor:      6000,
				PaidMinor:         10000,
				ByCategory: []CategoryAmount{
					{Category: category.Dining, AmountMinor: 4000},
					{Category: category.General, AmountMinor: 2000},
				},
				TopExpenses: []domainexpense.Expense{
					{
						ID: usdID, Payers: []domainexpense.Payer{{Person: testUser(meID, "Alex"), PaidMinor: 10000}},
						Shares: []domainexpense.Share{{Person: testUser(meID, "Alex"), OwedMinor: 4000}}, MyEffectMinor: 6000,
					},
					{
						ID: gbpID, Payers: []domainexpense.Payer{{Person: testUser(beaID, "Bea"), PaidMinor: 1000}},
						Shares: []domainexpense.Share{{Person: testUser(meID, "Alex"), OwedMinor: 1000}}, MyEffectMinor: -1000,
					},
				},
			},
		},
		{
			name:            "rates unavailable leaves the currency out",
			failingCurrency: "EUR",
			gatewayErr:      domainfx.ErrRatesUnavailable,
			novShare:        4000,
			novPaid:         10000,
			want: InsightsOutput{
				Currency:          "USD",
				LeftOutCurrencies: []money.Currency{"EUR"},
				MyShareMinor:      4000,
				PaidMinor:         10000,
				ByCategory:        []CategoryAmount{{Category: category.Dining, AmountMinor: 4000}},
				TopExpenses: []domainexpense.Expense{
					{
						ID: usdID, Payers: []domainexpense.Payer{{Person: testUser(meID, "Alex"), PaidMinor: 10000}},
						Shares: []domainexpense.Share{{Person: testUser(meID, "Alex"), OwedMinor: 4000}}, MyEffectMinor: 6000,
					},
				},
			},
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			service, repository, gateway := newTestService(t)
			entries := []domainbalance.Entry{
				testEntry(usdID.String(), flatID, domainexpense.KindExpense, category.Dining, "USD", november,
					[]split.Payer{payer(meID, 10000)}, []split.Share{share(meID, 4000), share(beaID, 6000)}),
				testEntry(failingID.String(), flatID, domainexpense.KindExpense, category.General, test.failingCurrency, november,
					[]split.Payer{payer(meID, 5000)}, []split.Share{share(meID, 5000)}),
			}
			if test.convertible {
				entries = append(entries, testEntry(gbpID.String(), flatID, domainexpense.KindExpense, category.General, "GBP", october,
					[]split.Payer{payer(beaID, 1000)}, []split.Share{share(meID, 1000)}))
				gateway.EXPECT().GetRates(mock.Anything, money.Currency("GBP")).Return(domainfx.Rates{
					Base: "GBP", Date: "2026-11-19", Quotes: map[money.Currency]string{"USD": "2"},
				}, nil)
			}
			repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return(entries, nil)
			gateway.EXPECT().GetRates(mock.Anything, test.failingCurrency).Return(domainfx.Rates{}, test.gatewayErr)
			topIDs := make([]uuid.UUID, 0, len(test.want.TopExpenses))
			for _, expense := range test.want.TopExpenses {
				topIDs = append(topIDs, expense.ID)
			}
			repository.EXPECT().ListExpenseRecords(mock.Anything, meID, topIDs).Return(test.want.TopExpenses, nil)

			months := emptyMonths()
			months[10] = MonthAmount{Month: "2026-10", MyShareMinor: test.octShare}
			months[11] = MonthAmount{Month: "2026-11", MyShareMinor: test.novShare, PaidMinor: test.novPaid}
			want := test.want
			want.ByMonth = months

			output, err := service.GetInsights(context.Background(), InsightsInput{Me: meID, DefaultCurrency: "USD"})
			require.NoError(t, err)
			require.Empty(t, cmp.Diff(want, output))
		})
	}
}

func TestGetInsightsFiltersByExplicitRange(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().ListEntriesForPerson(mock.Anything, meID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030031", flatID, domainexpense.KindExpense, category.Dining, "USD", november,
			[]split.Payer{payer(meID, 4000)}, []split.Share{share(meID, 4000)}),
		testEntry("0195df03-b401-7000-8000-000000030032", flatID, domainexpense.KindExpense, category.General, "USD", october,
			[]split.Payer{payer(meID, 1000)}, []split.Share{share(meID, 1000)}),
	}, nil)
	repository.EXPECT().ListExpenseRecords(mock.Anything, mock.Anything, mock.Anything).Return([]domainexpense.Expense{
		{ID: uuid.MustParse("0195df03-b401-7000-8000-000000030031")},
	}, nil)

	output, err := service.GetInsights(context.Background(), InsightsInput{
		Me:              meID,
		DefaultCurrency: "USD",
		DateFrom:        time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC),
		DateTo:          time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC),
	})
	require.NoError(t, err)
	require.Equal(t, int64(4000), output.MyShareMinor)
	require.Empty(t, cmp.Diff([]MonthAmount{{Month: "2026-11", MyShareMinor: 4000, PaidMinor: 4000}}, output.ByMonth))
}

func TestGetInsightsInOneGroupSkipsOtherMembersEntries(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(domaingroup.Group{ID: flatID, Name: "Flat", SimplifyDebts: true}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"),
	}, nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030041", flatID, domainexpense.KindExpense, category.Dining, "USD", november,
			[]split.Payer{payer(meID, 4000)}, []split.Share{share(meID, 4000)}),
		testEntry("0195df03-b401-7000-8000-000000030042", flatID, domainexpense.KindExpense, category.General, "USD", november,
			[]split.Payer{payer(beaID, 2500)}, []split.Share{share(beaID, 1500), share(cyID, 1000)}),
	}, nil)
	repository.EXPECT().ListExpenseRecords(mock.Anything, meID, []uuid.UUID{
		uuid.MustParse("0195df03-b401-7000-8000-000000030041"),
	}).Return([]domainexpense.Expense{{ID: uuid.MustParse("0195df03-b401-7000-8000-000000030041")}}, nil)

	output, err := service.GetInsights(context.Background(), InsightsInput{Me: meID, DefaultCurrency: "USD", GroupID: flatID})
	require.NoError(t, err)
	require.Equal(t, int64(4000), output.MyShareMinor)
	require.Equal(t, int64(4000), output.PaidMinor)
	require.Len(t, output.ByCategory, 1)
}

func TestGetInsightsHidesGroupsTheViewerIsNotIn(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(domaingroup.Group{ID: flatID}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)

	_, err := service.GetInsights(context.Background(), InsightsInput{Me: meID, DefaultCurrency: "USD", GroupID: flatID})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}

func TestGetGroupTotals(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(domaingroup.Group{ID: flatID, Name: "Flat", SimplifyDebts: true}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"), testUser(cyID, "Cy"),
	}, nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030051", flatID, domainexpense.KindExpense, category.Dining, "USD", november,
			[]split.Payer{payer(meID, 9000)}, []split.Share{share(meID, 3000), share(beaID, 3000), share(cyID, 3000)}),
		testEntry("0195df03-b401-7000-8000-000000030052", flatID, domainexpense.KindExpense, category.General, "USD", october,
			[]split.Payer{payer(beaID, 1000)}, []split.Share{share(beaID, 1000)}),
		testEntry("0195df03-b401-7000-8000-000000030053", flatID, domainexpense.KindPayment, category.Payment, "USD", november,
			[]split.Payer{payer(beaID, 500)}, []split.Share{share(meID, 500)}),
		testEntry("0195df03-b401-7000-8000-000000030054", flatID, domainexpense.KindExpense, category.Lodging, "EUR", november,
			[]split.Payer{payer(cyID, 4000)}, []split.Share{share(cyID, 2000), share(meID, 2000)}),
	}, nil)

	output, err := service.GetGroupTotals(context.Background(), GroupTotalsInput{GroupID: flatID, ViewerID: meID})
	require.NoError(t, err)

	expected := []GroupTotal{
		{
			Currency: "EUR", SpentMinor: 4000,
			Members: []GroupTotalMember{
				{Person: testUser(meID, "Alex"), PaidMinor: 0, ShareMinor: 2000},
				{Person: testUser(beaID, "Bea"), PaidMinor: 0, ShareMinor: 0},
				{Person: testUser(cyID, "Cy"), PaidMinor: 4000, ShareMinor: 2000},
			},
		},
		{
			Currency: "USD", SpentMinor: 10000,
			Members: []GroupTotalMember{
				{Person: testUser(meID, "Alex"), PaidMinor: 9000, ShareMinor: 3000},
				{Person: testUser(beaID, "Bea"), PaidMinor: 1000, ShareMinor: 4000},
				{Person: testUser(cyID, "Cy"), PaidMinor: 0, ShareMinor: 3000},
			},
		},
	}
	require.Empty(t, cmp.Diff(expected, output.Totals))
}

func TestGetGroupTotalsRespectsTheDateRange(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(domaingroup.Group{ID: flatID}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{
		testUser(meID, "Alex"), testUser(beaID, "Bea"),
	}, nil)
	repository.EXPECT().ListEntriesByGroup(mock.Anything, flatID).Return([]domainbalance.Entry{
		testEntry("0195df03-b401-7000-8000-000000030061", flatID, domainexpense.KindExpense, category.Dining, "USD", november,
			[]split.Payer{payer(meID, 4000)}, []split.Share{share(meID, 4000)}),
		testEntry("0195df03-b401-7000-8000-000000030062", flatID, domainexpense.KindExpense, category.General, "USD", october,
			[]split.Payer{payer(meID, 1000)}, []split.Share{share(meID, 1000)}),
	}, nil)

	output, err := service.GetGroupTotals(context.Background(), GroupTotalsInput{
		GroupID:  flatID,
		ViewerID: meID,
		DateFrom: time.Date(2026, 11, 1, 0, 0, 0, 0, time.UTC),
	})
	require.NoError(t, err)
	require.Len(t, output.Totals, 1)
	require.Equal(t, int64(4000), output.Totals[0].SpentMinor)
}

func TestGetGroupTotalsHidesGroupsTheViewerIsNotIn(t *testing.T) {
	t.Parallel()

	service, repository, _ := newTestService(t)
	repository.EXPECT().GetGroup(mock.Anything, flatID).Return(domaingroup.Group{ID: flatID}, nil)
	repository.EXPECT().ListGroupMembers(mock.Anything, flatID).Return([]domainuser.User{testUser(beaID, "Bea")}, nil)

	_, err := service.GetGroupTotals(context.Background(), GroupTotalsInput{GroupID: flatID, ViewerID: meID})
	require.ErrorIs(t, err, domaingroup.ErrGroupNotFound)
}
