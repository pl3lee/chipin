// Package conversion turns one scope's pairwise debts into the zero-sum ledger
// entries that move every balance into a single currency, and describes what
// each person's balance becomes. Every function is pure.
package conversion

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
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

// ScopeRef is one conversion's scope: a group, or a direct friendship's two
// people in either order.
type ScopeRef struct {
	Kind      Scope
	GroupID   uuid.UUID
	PersonIDs []uuid.UUID
}

// LockKey names the scope a conversion serializes on, so two conversions of the
// same group or the same two people cannot both move the same balances.
func (r ScopeRef) LockKey() string {
	if r.Kind != ScopeDirect {
		return "group:" + r.GroupID.String()
	}
	people := make([]string, 0, len(r.PersonIDs))
	for _, person := range r.PersonIDs {
		people = append(people, person.String())
	}
	slices.Sort(people)

	return "direct:" + strings.Join(people, ":")
}

// Record is one conversion ready to store: the conversion, the ledger rows it
// writes and the activity that announces it.
type Record struct {
	Conversion Conversion
	Legs       []domainexpense.Expense
	Activity   domainactivity.NewActivity
}

// LedgerReader reads one scope's ledger rows inside the transaction that holds
// its conversion lock.
type LedgerReader interface {
	ListEntriesByGroup(ctx context.Context, groupID uuid.UUID) ([]domainbalance.Entry, error)
	ListEntriesForPerson(ctx context.Context, personID uuid.UUID) ([]domainbalance.Entry, error)
}

// BuildFunc plans one conversion from the ledger the locked transaction read.
type BuildFunc func(ctx context.Context, reader LedgerReader) (Record, error)

// Leg is one person's balance in the scope before the conversion and their
// balance in the target currency afterwards.
type Leg struct {
	PersonID uuid.UUID
	From     []money.Money
	To       money.Money
}

// Entry is one zero-sum ledger entry of a conversion: payers paid, shares owe.
// A converted currency's entries each reverse one pairwise debt, so the entries
// net every person's balance in that currency to zero too; the target currency's
// entry carries the converted values.
type Entry struct {
	Currency money.Currency
	Payers   []split.Payer
	Shares   []split.Share
}

// Table is the rate table a conversion used: quotes from each converted
// currency into Base on Date, as exact decimal strings.
type Table struct {
	Base       money.Currency
	Date       string
	Quotes     map[money.Currency]string
	QuoteDates map[money.Currency]string
}

// Result is one planned conversion: its entries, its rate table and the
// per-person balances before and after.
type Result struct {
	Target  money.Currency
	Table   Table
	Entries []Entry
	Legs    []Leg
}
