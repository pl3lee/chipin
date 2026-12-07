package seed

import (
	"context"

	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

// ReviewPersonName is the name the App Review person is made with.
const ReviewPersonName = "App Review"

const (
	averyName     = "Avery Brooks"
	rileyName     = "Riley Park"
	noorName      = "Noor Haddad"
	okaforName    = "Sam Okafor"
	sunsetGroup   = "Sunset apartment"
	suppersReview = "Sunday suppers"
	kyotoGroup    = "Kyoto trip"
)

// RunReview writes the App Review sample data: every counterparty is a
// placeholder the review person made.
func RunReview(ctx context.Context, deps Deps, actor domainuser.User) (Report, error) {
	return run(ctx, deps, actor, reviewPlan())
}

func reviewPlan() plan {
	return plan{
		groups: []groupPlan{
			{
				key: sunsetGroup, name: sunsetGroup, kind: domaingroup.KindHome, currency: "USD",
				members: []string{averyName, rileyName},
			},
			{
				key: suppersReview, name: suppersReview, kind: domaingroup.KindOther, currency: "USD",
				members: []string{noorName, okaforName, averyName},
			},
			{
				key: kyotoGroup, name: kyotoGroup, kind: domaingroup.KindTrip, currency: "JPY",
				members: []string{noorName, okaforName},
			},
		},
		expenses: reviewExpenses(),
		payments: reviewPayments(),
		conversions: []conversionPlan{
			{person: rileyName, currency: "USD", daysAgo: 1},
			{group: kyotoGroup, currency: "USD", daysAgo: 1},
		},
	}
}

func reviewExpenses() []expenseFixture {
	allSunset := []string{selfName, averyName, rileyName}
	allSuppers := []string{selfName, noorName, okaforName, averyName}
	allKyoto := []string{selfName, noorName, okaforName}

	return []expenseFixture{
		{
			group: sunsetGroup, atMonthStart: true, description: "Rent", category: domaincategory.Rent, total: 240000,
			payers: paid(selfName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: selfName, value: "60"},
				valueFixture{name: averyName, value: "30"},
				valueFixture{name: rileyName, value: "10"},
			),
			comments: []string{"The lease renews in the spring."},
			repeat:   domainexpense.RepeatMonthly,
		},
		{
			group: sunsetGroup, daysAgo: 12, description: "Groceries at the corner shop", category: domaincategory.Groceries, total: 12840,
			payers: paid(averyName), method: domainsplit.MethodEqual, participants: equal(allSunset...),
		},
		{
			group: sunsetGroup, daysAgo: 20, description: "Internet bill", category: domaincategory.Internet, total: 6500,
			payers: paid(selfName), method: domainsplit.MethodExact,
			participants: exact(
				amountFixture{name: selfName, minor: 3250},
				amountFixture{name: averyName, minor: 3250},
			),
		},
		{
			group: sunsetGroup, daysAgo: 45, description: "Kitchen shelves", category: domaincategory.Furniture, total: 18900,
			payers: paid(rileyName), method: domainsplit.MethodPercent,
			participants: percents(
				valueFixture{name: selfName, value: "50"},
				valueFixture{name: averyName, value: "25"},
				valueFixture{name: rileyName, value: "25"},
			),
			notes: "Two boxes, assembled on the weekend.",
		},
		{
			group: sunsetGroup, daysAgo: 6, description: "Cleaning supplies", category: domaincategory.Household, total: 4210,
			payers: paid(selfName), method: domainsplit.MethodEqual, participants: equal(allSunset...),
		},
		{
			group: sunsetGroup, daysAgo: 33, description: "Plumber call", category: domaincategory.Maintenance, total: 9500,
			payers: paid(selfName), method: domainsplit.MethodAdjustment,
			participants: adjustments(
				amountFixture{name: selfName, minor: -500},
				amountFixture{name: averyName, minor: 0},
				amountFixture{name: rileyName, minor: 500},
			),
			notes: "The bathroom tap had to be replaced.",
		},
		{
			group: suppersReview, daysAgo: 10, description: "Supper club pizza", category: domaincategory.Dining, total: 7250,
			payers: paid(noorName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersReview, daysAgo: 17, description: "Farmers market haul", category: domaincategory.Groceries, total: 5320,
			payers: paid(selfName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: selfName, value: "1"},
				valueFixture{name: noorName, value: "1"},
				valueFixture{name: okaforName, value: "1"},
				valueFixture{name: averyName, value: "2"},
			),
		},
		{
			group: suppersReview, daysAgo: 24, description: "Wine for the table", category: domaincategory.Drinks, total: 4800,
			payers: paid(okaforName), method: domainsplit.MethodExact,
			participants: exact(
				amountFixture{name: selfName, minor: 1200},
				amountFixture{name: noorName, minor: 1200},
				amountFixture{name: okaforName, minor: 1200},
				amountFixture{name: averyName, minor: 1200},
			),
		},
		{
			group: suppersReview, daysAgo: 31, description: "Tasting menu", category: domaincategory.Dining, total: 96000,
			payers: paid(noorName), method: domainsplit.MethodItemized, extras: 22000,
			items: []itemFixture{
				{name: "Chef's menu", minor: 24000, people: []string{selfName, noorName}},
				{name: "Wine pairing", minor: 32000, people: []string{okaforName, averyName}},
				{name: "Dessert board", minor: 18000, people: allSuppers},
			},
			notes:    "Tax and tip are in the extras.",
			comments: []string{"The dessert board was worth it.", "Noor put the whole table on one card."},
		},
		{
			group: suppersReview, daysAgo: 38, description: "Taxi home", category: domaincategory.Taxi, total: 2600,
			payers: paid(averyName), method: domainsplit.MethodPercent,
			participants: percents(
				valueFixture{name: selfName, value: "25"},
				valueFixture{name: noorName, value: "25"},
				valueFixture{name: okaforName, value: "25"},
				valueFixture{name: averyName, value: "25"},
			),
		},
		{
			group: suppersReview, daysAgo: 52, description: "Movie rental", category: domaincategory.Entertainment, total: 1800,
			payers: paid(selfName), method: domainsplit.MethodAdjustment,
			participants: adjustments(
				amountFixture{name: selfName, minor: -100},
				amountFixture{name: noorName, minor: -100},
				amountFixture{name: okaforName, minor: -100},
				amountFixture{name: averyName, minor: 300},
			),
			notes: "Avery picked the film and took a bigger share of it.",
		},
		{
			group: kyotoGroup, daysAgo: 60, description: "Shinkansen tickets", category: domaincategory.Transit, total: 36000,
			payers: paid(selfName), method: domainsplit.MethodEqual, participants: equal(allKyoto...),
		},
		{
			group: kyotoGroup, daysAgo: 62, description: "Ryokan stay", category: domaincategory.Lodging, total: 148000,
			payers: paid(noorName), method: domainsplit.MethodEqual, participants: equal(allKyoto...),
			comments: []string{"Two nights, breakfast included."},
		},
		{
			group: kyotoGroup, daysAgo: 63, description: "Ramen at the station", category: domaincategory.Dining, total: 4200,
			payers: paid(okaforName), method: domainsplit.MethodEqual, participants: equal(allKyoto...),
		},
		{
			group: kyotoGroup, daysAgo: 64, description: "Temple entry", category: domaincategory.Activities, total: 3000,
			payers: paid(selfName), method: domainsplit.MethodEqual, participants: equal(allKyoto...),
		},
		{
			group: kyotoGroup, daysAgo: 65, description: "Souvenirs", category: domaincategory.Gifts, total: 12000,
			payers: paid(noorName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: selfName, value: "1"},
				valueFixture{name: noorName, value: "1"},
				valueFixture{name: okaforName, value: "2"},
			),
		},
		{
			daysAgo: 8, description: "Concert tickets", category: domaincategory.Entertainment, currency: domainmoney.Currency("USD"), total: 12000,
			payers: paid(selfName), method: domainsplit.MethodEqual, participants: equal(selfName, averyName),
			notes: "Direct split with Avery for the Friday show.",
		},
		{
			daysAgo: 22, description: "Cabin deposit", category: domaincategory.Lodging, currency: domainmoney.Currency("CAD"), total: 40000,
			payers: paid(selfName), method: domainsplit.MethodEqual, participants: equal(selfName, rileyName),
			notes: "Direct split with Riley for the lake cabin.",
		},
		{
			group: sunsetGroup, daysAgo: 2, description: "Airport parking", category: domaincategory.Flights, total: 5400,
			payers: paid(selfName), method: domainsplit.MethodEqual, participants: equal(allSunset...),
			deleted: true,
		},
	}
}

func reviewPayments() []paymentFixture {
	return []paymentFixture{
		{group: sunsetGroup, daysAgo: 5, from: averyName, to: selfName, amount: 12000, notes: "Rent share"},
	}
}
