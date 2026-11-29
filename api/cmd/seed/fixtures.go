package main

import (
	"strconv"
	"time"

	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
)

const (
	devName     = "Dev User"
	samName     = "Sam Rivera"
	alexName    = "Alex Chen"
	priyaName   = "Priya Nair"
	jordanName  = "Jordan Blake"
	grandmaName = "Grandma"

	lisbonGroupName  = "Lisbon trip"
	mapleGroupName   = "Maple Street"
	suppersGroupName = "Sunday suppers"
)

type expenseFixture struct {
	group        string
	daysAgo      int
	atMonthStart bool
	description  string
	category     domaincategory.ID
	currency     domainmoney.Currency
	total        int64
	payers       []payerFixture
	method       domainsplit.Method
	participants []participantFixture
	items        []itemFixture
	extras       int64
	notes        string
	comments     []string
	repeat       domainexpense.Repeat
	deleted      bool
}

// payerFixture is one payer. A zero amount means the person paid the rest of the
// total, which keeps single-payer fixtures short.
type payerFixture struct {
	name  string
	minor int64
}

type participantFixture struct {
	name  string
	value string
}

type itemFixture struct {
	name   string
	minor  int64
	people []string
}

type amountFixture struct {
	name  string
	minor int64
}

type valueFixture struct {
	name  string
	value string
}

type paymentFixture struct {
	group   string
	daysAgo int
	from    string
	to      string
	amount  int64
	notes   string
}

func equal(names ...string) []participantFixture {
	participants := make([]participantFixture, 0, len(names))
	for _, name := range names {
		participants = append(participants, participantFixture{name: name})
	}

	return participants
}

func exact(amounts ...amountFixture) []participantFixture {
	participants := make([]participantFixture, 0, len(amounts))
	for _, amount := range amounts {
		participants = append(participants, participantFixture{name: amount.name, value: strconv.FormatInt(amount.minor, 10)})
	}

	return participants
}

func adjustments(amounts ...amountFixture) []participantFixture {
	return exact(amounts...)
}

func shares(values ...valueFixture) []participantFixture {
	participants := make([]participantFixture, 0, len(values))
	for _, value := range values {
		participants = append(participants, participantFixture(value))
	}

	return participants
}

func percents(values ...valueFixture) []participantFixture {
	return shares(values...)
}

func paid(name string) []payerFixture {
	return []payerFixture{{name: name}}
}

func paidBy(amounts ...amountFixture) []payerFixture {
	payers := make([]payerFixture, 0, len(amounts))
	for _, amount := range amounts {
		payers = append(payers, payerFixture(amount))
	}

	return payers
}

func (s *seeder) expenseFixtures() []expenseFixture {
	allLisbon := []string{devName, samName, alexName, priyaName, jordanName}
	allMaple := []string{devName, alexName}
	allSuppers := []string{devName, samName, priyaName, jordanName, grandmaName}

	return []expenseFixture{
		{
			group: lisbonGroupName, daysAgo: 104, description: "Flights to Lisbon", category: domaincategory.Flights, total: 41200,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
			comments: []string{"Booked during the seat sale."},
		},
		{
			group: lisbonGroupName, daysAgo: 102, description: "Airbnb in Alfama", category: domaincategory.Lodging, total: 96000,
			payers: paid(samName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 30, description: "Pasteis de Belem", category: domaincategory.Dining, total: 1240,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 29, description: "Tram 28 tickets", category: domaincategory.Transit, total: 1800,
			payers: paid(priyaName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 29, description: "Time Out Market lunch", category: domaincategory.Dining, total: 8460,
			payers: paidBy(amountFixture{name: devName, minor: 5000}, amountFixture{name: samName}), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 28, description: "Sintra train tickets", category: domaincategory.Transit, total: 3200,
			payers: paid(jordanName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 28, description: "Taberna do Mar dinner", category: domaincategory.Dining, total: 8140,
			payers: paid(alexName), method: domainsplit.MethodItemized, extras: 740,
			items: []itemFixture{
				{name: "Bacalhau a bras", minor: 2400, people: []string{devName, samName}},
				{name: "Arroz de marisco", minor: 3200, people: []string{alexName, priyaName}},
				{name: "Vinho verde", minor: 1800, people: allLisbon},
			},
			notes:    "Tax and tip included in extras.",
			comments: []string{"The seafood rice was the best meal of the trip.", "Tip already included, no need to add more."},
		},
		{
			group: lisbonGroupName, daysAgo: 27, description: "Wine tasting at Vinhos", category: domaincategory.Drinks, total: 6200,
			payers: paid(devName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: devName, value: "2"},
				valueFixture{name: samName, value: "2"},
				valueFixture{name: alexName, value: "1"},
				valueFixture{name: priyaName, value: "1"},
				valueFixture{name: jordanName, value: "1"},
			),
		},
		{
			group: lisbonGroupName, daysAgo: 27, description: "Mercado da Ribeira groceries", category: domaincategory.Groceries, total: 3450,
			payers: paid(samName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 26, description: "Museu Nacional tickets", category: domaincategory.Activities, total: 2500,
			payers: paid(priyaName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 26, description: "Uber to the airport", category: domaincategory.Taxi, total: 1850,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allLisbon...),
		},
		{
			group: lisbonGroupName, daysAgo: 25, description: "Apartment cleaning fee", category: domaincategory.Household, total: 4000,
			payers: paid(jordanName), method: domainsplit.MethodPercent,
			participants: percents(
				valueFixture{name: devName, value: "30"},
				valueFixture{name: samName, value: "20"},
				valueFixture{name: alexName, value: "20"},
				valueFixture{name: priyaName, value: "20"},
				valueFixture{name: jordanName, value: "10"},
			),
		},
		{
			group: lisbonGroupName, daysAgo: 25, description: "Late checkout", category: domaincategory.Lodging, total: 3000,
			payers: paid(samName), method: domainsplit.MethodAdjustment,
			participants: adjustments(
				amountFixture{name: samName, minor: 1000},
				amountFixture{name: devName, minor: -250},
				amountFixture{name: alexName, minor: -250},
				amountFixture{name: priyaName, minor: -250},
				amountFixture{name: jordanName, minor: -250},
			),
			notes: "Sam stayed the extra night.",
		},
		{
			group: mapleGroupName, daysAgo: 118, description: "Utility deposit", category: domaincategory.Utilities, total: 15000,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 113, description: "Birthday cake for Alex", category: domaincategory.Gifts, total: 4200,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 112, description: "IKEA bookshelf", category: domaincategory.Furniture, total: 24900,
			payers: paid(devName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: devName, value: "3"},
				valueFixture{name: alexName, value: "2"},
			),
			notes: "Sits in the shared study.",
		},
		{
			group: mapleGroupName, daysAgo: 100, description: "Internet setup", category: domaincategory.Internet, total: 8900,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 95, description: "Costco run", category: domaincategory.Groceries, total: 21450,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 88, description: "Hydro bill", category: domaincategory.Utilities, total: 12400,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 81, description: "Lawn mower", category: domaincategory.Maintenance, total: 18900,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 74, description: "Pet food", category: domaincategory.Pets, total: 4320,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 70, description: "Plumber call", category: domaincategory.Maintenance, total: 9500,
			payers: paid(devName), method: domainsplit.MethodAdjustment,
			participants: adjustments(
				amountFixture{name: devName, minor: -250},
				amountFixture{name: alexName, minor: -250},
			),
			notes: "The bathroom tap had to be replaced.",
		},
		{
			group: mapleGroupName, daysAgo: 64, description: "House cleaning", category: domaincategory.Household, total: 15000,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 58, description: "Costco membership renewal", category: domaincategory.Subscriptions, total: 6000,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 56, description: "Dinner with the neighbours", category: domaincategory.Dining, total: 9860,
			payers: paid(alexName), method: domainsplit.MethodExact,
			participants: exact(
				amountFixture{name: devName, minor: 4860},
				amountFixture{name: alexName, minor: 5000},
			),
			comments: []string{"Alex had the steak, hence the extra."},
		},
		{
			group: mapleGroupName, daysAgo: 49, description: "Furnace replacement", category: domaincategory.Maintenance, total: 320000,
			payers: paid(alexName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: devName, value: "3"},
				valueFixture{name: alexName, value: "2"},
			),
			notes: "Half up front, the rest on delivery.",
		},
		{
			group: mapleGroupName, atMonthStart: true, description: "Rent", category: domaincategory.Rent, total: 240000,
			payers: paid(devName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: devName, value: "60"},
				valueFixture{name: alexName, value: "40"},
			),
			repeat:   domainexpense.RepeatMonthly,
			comments: []string{"Goes out on the first of the month."},
		},
		{
			group: mapleGroupName, daysAgo: 42, description: "Water bill", category: domaincategory.Utilities, total: 6300,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 35, description: "Coffee table", category: domaincategory.Furniture, total: 12800,
			payers: paid(devName), method: domainsplit.MethodPercent,
			participants: percents(
				valueFixture{name: devName, value: "50"},
				valueFixture{name: alexName, value: "50"},
			),
		},
		{
			group: mapleGroupName, daysAgo: 28, description: "Grocery delivery", category: domaincategory.Groceries, total: 8925,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 21, description: "Internet bill", category: domaincategory.Internet, total: 6500,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 14, description: "Movie night snacks", category: domaincategory.Groceries, total: 2140,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 9, description: "Hydro bill", category: domaincategory.Utilities, total: 11800,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: mapleGroupName, daysAgo: 5, description: "Renters insurance", category: domaincategory.Insurance, total: 2450,
			payers: paid(alexName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
			deleted: true,
		},
		{
			group: mapleGroupName, daysAgo: 3, description: "Household supplies", category: domaincategory.Household, total: 3675,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allMaple...),
		},
		{
			group: suppersGroupName, daysAgo: 107, description: "Supper club pizza night", category: domaincategory.Dining, total: 7250,
			payers: paid(samName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 96, description: "Sushi takeout", category: domaincategory.Dining, total: 9600,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 90, description: "Wine for supper", category: domaincategory.Drinks, total: 4800,
			payers: paid(priyaName), method: domainsplit.MethodShares,
			participants: shares(
				valueFixture{name: devName, value: "1"},
				valueFixture{name: samName, value: "1"},
				valueFixture{name: priyaName, value: "1"},
				valueFixture{name: jordanName, value: "2"},
			),
		},
		{
			group: suppersGroupName, daysAgo: 77, description: "Movie rental", category: domaincategory.Entertainment, total: 1800,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 76, description: "Taco night", category: domaincategory.Dining, total: 6410,
			payers: paid(jordanName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
			comments: []string{"Same place next month?"},
		},
		{
			group: suppersGroupName, daysAgo: 68, description: "Farmers market", category: domaincategory.Groceries, total: 5320,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 60, description: "Winery supper", category: domaincategory.Dining, total: 90000,
			payers: paid(priyaName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
			notes: "Priya put the tasting menu on her card.",
		},
		{
			group: suppersGroupName, daysAgo: 55, description: "Sunday brunch", category: domaincategory.Dining, total: 8940,
			payers: paidBy(amountFixture{name: samName, minor: 4000}, amountFixture{name: priyaName}), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 48, description: "Board game night", category: domaincategory.Games, total: 3600,
			payers: paid(priyaName), method: domainsplit.MethodExact,
			participants: exact(
				amountFixture{name: devName, minor: 1200},
				amountFixture{name: samName, minor: 1200},
				amountFixture{name: priyaName, minor: 600},
				amountFixture{name: jordanName, minor: 600},
			),
		},
		{
			group: suppersGroupName, daysAgo: 40, description: "Taxi home", category: domaincategory.Taxi, total: 2600,
			payers: paid(samName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 34, description: "Cottage weekend", category: domaincategory.Lodging, total: 150000,
			payers: paid(samName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
			comments: []string{"Sam booked the whole place for two nights."},
		},
		{
			group: suppersGroupName, daysAgo: 31, description: "Kitchen restock", category: domaincategory.Groceries, total: 4780,
			payers: paid(jordanName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 19, description: "Thai delivery", category: domaincategory.Dining, total: 8150,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 11, description: "Ice cream run", category: domaincategory.Coffee, total: 2240,
			payers: paid(samName), method: domainsplit.MethodEqual, participants: equal(allSuppers...),
		},
		{
			group: suppersGroupName, daysAgo: 4, description: "Sunday roast", category: domaincategory.Groceries, total: 6375,
			payers: paid(priyaName), method: domainsplit.MethodPercent,
			participants: percents(
				valueFixture{name: devName, value: "30"},
				valueFixture{name: samName, value: "30"},
				valueFixture{name: priyaName, value: "25"},
				valueFixture{name: jordanName, value: "15"},
			),
		},
		{
			daysAgo: 12, description: "Concert tickets", category: domaincategory.Entertainment, currency: domainmoney.Currency("USD"), total: 12000,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(devName, jordanName),
			notes: "Direct split with Jordan for the Friday show.",
		},
		{
			daysAgo: 6, description: "Ramen in Tokyo", category: domaincategory.Dining, currency: domainmoney.Currency("JPY"), total: 4800,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(devName, priyaName),
			notes: "Direct split with Priya from the Tokyo trip.",
		},
		{
			daysAgo: 20, description: "Cottage deposit", category: domaincategory.Lodging, currency: domainmoney.Currency("CAD"), total: 40000,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(devName, alexName),
			notes: "Direct split with Alex for the lake cottage.",
		},
		{
			daysAgo: 15, description: "Bangkok night market", category: domaincategory.Dining, currency: domainmoney.Currency("THB"), total: 120000,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(devName, samName),
			notes: "Direct split with Sam from the Bangkok trip.",
		},
		{
			daysAgo: 10, description: "Taipei night market", category: domaincategory.Dining, currency: domainmoney.Currency("TWD"), total: 96000,
			payers: paid(devName), method: domainsplit.MethodEqual, participants: equal(devName, priyaName),
			notes: "Direct split with Priya from the Taipei trip.",
		},
	}
}

func (s *seeder) paymentFixtures() []paymentFixture {
	return []paymentFixture{
		{group: lisbonGroupName, daysAgo: 22, from: priyaName, to: devName, amount: 4500, notes: "Flights share"},
		{group: mapleGroupName, daysAgo: 8, from: devName, to: alexName, amount: 12000, notes: "Deposit share"},
	}
}

func (s *seeder) fixtureDate(fixture expenseFixture) time.Time {
	if fixture.atMonthStart {
		return monthStart(s.anchor)
	}

	return dayStart(s.anchor.AddDate(0, 0, -fixture.daysAgo))
}

func monthStart(anchor time.Time) time.Time {
	return time.Date(anchor.Year(), anchor.Month(), 1, 0, 0, 0, 0, time.UTC)
}

func dayStart(value time.Time) time.Time {
	return time.Date(value.Year(), value.Month(), value.Day(), 0, 0, 0, 0, time.UTC)
}
