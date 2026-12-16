// Package insights aggregates a person's spending and one group's totals from
// ledger entries, converting foreign currencies with the FX gateway.
package insights

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	"github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type LedgerEntryRepository interface {
	ListEntriesForPerson(ctx context.Context, personID uuid.UUID) ([]domainbalance.Entry, error)
	ListEntriesByGroup(ctx context.Context, groupID uuid.UUID) ([]domainbalance.Entry, error)
	GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error)
	ListGroupMembers(ctx context.Context, groupID uuid.UUID) ([]domainuser.User, error)
	ListExpenseRecords(ctx context.Context, userID uuid.UUID, expenseIDs []uuid.UUID) ([]domainexpense.Expense, error)
	ListPersons(ctx context.Context, personIDs []uuid.UUID) ([]domainuser.User, error)
}

type FXGateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

// InsightsInput asks for the signed-in person's spending. GroupID, DateFrom and
// DateTo are optional; without dates the range is the last twelve months.
type InsightsInput struct {
	Me              uuid.UUID
	DefaultCurrency money.Currency
	GroupID         uuid.UUID
	DateFrom        time.Time
	DateTo          time.Time
}

type CategoryAmount struct {
	Category    category.ID
	AmountMinor int64
}

type MonthAmount struct {
	Month        string
	MyShareMinor int64
	PaidMinor    int64
}

// InsightsOutput is my spending in my default currency. Approximate is true when
// a foreign currency was converted, and RatesDate is then the latest quote date
// used converting my share (empty when my share needed no conversion). LeftOutCurrencies lists,
// sorted, the currencies whose amounts no rate could convert; those amounts are in
// no figure of this output. It is nil when nothing was left out.
type InsightsOutput struct {
	Currency          money.Currency
	LeftOutCurrencies []money.Currency
	Approximate       bool
	RatesDate         string
	MyShareMinor      int64
	PaidMinor         int64
	ByCategory        []CategoryAmount
	ByMonth           []MonthAmount
	TopExpenses       []domainexpense.Expense
}

type GroupTotalsInput struct {
	ViewerID uuid.UUID
	GroupID  uuid.UUID
	DateFrom time.Time
	DateTo   time.Time
}

type GroupTotalMember struct {
	Person     domainuser.User
	PaidMinor  int64
	ShareMinor int64
}

type GroupTotal struct {
	Currency   money.Currency
	SpentMinor int64
	Members    []GroupTotalMember
}

type GroupTotalsOutput struct {
	Totals []GroupTotal
}
