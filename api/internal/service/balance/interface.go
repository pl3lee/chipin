// Package balance answers who owes whom: overall totals, per-group positions,
// friend balance explanations and settle up suggestions, all derived from the
// pure ledger math in internal/domain/ledger.
package balance

import (
	"context"

	"github.com/google/uuid"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type LedgerEntryRepository interface {
	ListEntriesByGroup(ctx context.Context, groupID uuid.UUID) ([]domainbalance.Entry, error)
	ListEntriesForPerson(ctx context.Context, personID uuid.UUID) ([]domainbalance.Entry, error)
	GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error)
	ListGroupsForPerson(ctx context.Context, personID uuid.UUID) ([]domaingroup.Group, error)
	ListGroupMembers(ctx context.Context, groupID uuid.UUID) ([]domainuser.User, error)
	ListFriends(ctx context.Context, personID uuid.UUID) ([]domainuser.User, error)
	GetPerson(ctx context.Context, personID uuid.UUID) (domainuser.User, error)
	ListPersons(ctx context.Context, personIDs []uuid.UUID) ([]domainuser.User, error)
}

type FXGateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

type BalancesInput struct {
	Me              uuid.UUID
	DefaultCurrency money.Currency
}

type CurrencyTotal struct {
	Currency      money.Currency
	OwedToMeMinor int64
	IOweMinor     int64
	NetMinor      int64
}

// ConvertedTotal is the overall position in one currency, converted with FX
// rates quoted on RatesDate.
type ConvertedTotal struct {
	Currency      money.Currency
	OwedToMeMinor int64
	IOweMinor     int64
	NetMinor      int64
	RatesDate     string
}

// ConvertedBalances is a row's balance in the viewer's default currency,
// converted at RatesDate with the FX gateway.
type ConvertedBalances struct {
	Currency    money.Currency
	AmountMinor int64
	RatesDate   string
}

type PersonBalances struct {
	Person    domainuser.User
	Balances  []money.Money
	Converted *ConvertedBalances
	Groups    []GroupBalanceLine
	Direct    []money.Money
}

type GroupPosition struct {
	GroupID   uuid.UUID
	Balances  []money.Money
	Converted *ConvertedBalances
}

type BalancesOutput struct {
	Totals    []CurrencyTotal
	Converted *ConvertedTotal
	Friends   []PersonBalances
	Groups    []GroupPosition
}

type GroupBalancesInput struct {
	GroupID         uuid.UUID
	ViewerID        uuid.UUID
	DefaultCurrency money.Currency
	SimplifyDebts   *bool
}

type MemberBalances struct {
	Person    domainuser.User
	Balances  []money.Money
	Converted *ConvertedBalances
}

type Debt struct {
	From        domainuser.User
	To          domainuser.User
	Currency    money.Currency
	AmountMinor int64
}

type GroupBalancesOutput struct {
	Members    []MemberBalances
	Debts      []Debt
	Simplified bool
}

type FriendBalanceInput struct {
	Me              uuid.UUID
	Other           uuid.UUID
	DefaultCurrency money.Currency
}

type GroupBalanceLine struct {
	GroupID   uuid.UUID
	GroupName string
	Balances  []money.Money
	Converted *ConvertedBalances
}

type FriendBalanceOutput struct {
	Person    domainuser.User
	Balances  []money.Money
	Converted *ConvertedBalances
	Groups    []GroupBalanceLine
	Direct    []money.Money
}

type SettleUpInput struct {
	Me       uuid.UUID
	GroupID  uuid.UUID
	PersonID uuid.UUID
}

// Suggestion is one debt I can record a payment for. GroupID is nil for a
// direct debt.
type Suggestion struct {
	From        domainuser.User
	To          domainuser.User
	Currency    money.Currency
	AmountMinor int64
	GroupID     *uuid.UUID
}

// SettleUpOutput lists the debts I can settle, largest first.
type SettleUpOutput struct {
	Suggestions []Suggestion
}
