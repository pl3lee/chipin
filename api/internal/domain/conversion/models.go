// Package conversion turns the nets of one scope into the zero-sum ledger
// entries that move every balance into a single currency, and describes what
// each person's balance becomes. Every function is pure.
package conversion

import (
	"time"

	"github.com/google/uuid"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	"github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

// Conversion is a recorded move of one scope's balances into one currency. Its
// Legs are the balances the conversion found and produced, kept so the record
// reads back after the rates change.
type Conversion struct {
	ID               uuid.UUID
	Scope            Scope
	GroupID          uuid.UUID
	PersonIDs        []uuid.UUID
	Target           money.Currency
	Table            Table
	PrimaryExpenseID uuid.UUID
	Legs             []Leg
	CreatedBy        domainuser.User
	CreatedAt        time.Time
	DeletedAt        time.Time
}

// Deletion soft deletes or restores a conversion and every leg it wrote.
type Deletion struct {
	ActorUserID  uuid.UUID
	ConversionID uuid.UUID
	Deleted      bool
	DeletedAt    time.Time
	UpdatedAt    time.Time
}

// Scope is what a conversion covers: one group's members or one direct
// friendship.
type Scope string

const (
	ScopeGroup  Scope = "group"
	ScopeDirect Scope = "direct"
)

// Leg is one person's balance in the scope before the conversion and their
// balance in the target currency afterwards.
type Leg struct {
	PersonID uuid.UUID
	From     []money.Money
	To       money.Money
}

// Entry is one zero-sum ledger entry of a conversion: payers paid, shares owe.
// The entries of one conversion net every person's balance in each converted
// currency to zero and leave the converted value in the target currency.
type Entry struct {
	Currency money.Currency
	Payers   []split.Payer
	Shares   []split.Share
}

// Table is the rate table a conversion used: quotes from each converted
// currency into Base on Date, as exact decimal strings.
type Table struct {
	Base   money.Currency
	Date   string
	Quotes map[money.Currency]string
}

// Result is one planned conversion: its entries, its rate table and the
// per-person balances before and after.
type Result struct {
	Target  money.Currency
	Table   Table
	Entries []Entry
	Legs    []Leg
}
