// Package conversion records the move of a group's or a direct friendship's
// balances into one currency: the preview, the write, and undo.
package conversion

import (
	"context"
	"time"

	"github.com/google/uuid"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainbalance "github.com/pl3lee/chipin/api/internal/domain/balance"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainfx "github.com/pl3lee/chipin/api/internal/domain/fx"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

type LedgerEntryRepository interface {
	ListEntriesByGroup(ctx context.Context, groupID uuid.UUID) ([]domainbalance.Entry, error)
	ListEntriesForPerson(ctx context.Context, personID uuid.UUID) ([]domainbalance.Entry, error)
	GetGroup(ctx context.Context, groupID uuid.UUID) (domaingroup.Group, error)
	ListGroupMembers(ctx context.Context, groupID uuid.UUID) ([]domainuser.User, error)
	GetPerson(ctx context.Context, personID uuid.UUID) (domainuser.User, error)
	ListFriends(ctx context.Context, personID uuid.UUID) ([]domainuser.User, error)
	ListPersons(ctx context.Context, personIDs []uuid.UUID) ([]domainuser.User, error)
}

type ConversionRepository interface {
	CreateConversion(ctx context.Context, conversion domainconversion.Conversion, legs []domainexpense.Expense, record domainactivity.NewActivity) (domainconversion.Conversion, error)
	GetConversion(ctx context.Context, conversionID uuid.UUID) (domainconversion.Conversion, error)
	SetConversionDeleted(ctx context.Context, input domainconversion.Deletion, record domainactivity.NewActivity) (domainconversion.Conversion, error)
}

type FXGateway interface {
	GetRates(ctx context.Context, base money.Currency) (domainfx.Rates, error)
}

// Input is one preview or one recorded conversion: a group or one direct
// friend, and the currency everything moves into.
type Input struct {
	Actor    domainuser.User
	ViaAgent bool
	GroupID  uuid.UUID
	PersonID uuid.UUID
	Currency money.Currency
}

// Leg is one person's balance in the scope and what it becomes in the target
// currency.
type Leg struct {
	Person domainuser.User
	From   []money.Money
	To     money.Money
}

type PreviewOutput struct {
	Currency  money.Currency
	RatesDate string
	Legs      []Leg
}

// Conversion is a recorded conversion as the API and MCP return it.
type Conversion struct {
	ID        uuid.UUID
	Scope     domainconversion.Scope
	GroupID   uuid.UUID
	Currency  money.Currency
	RatesDate string
	Legs      []Leg
	CreatedBy domainuser.User
	CreatedAt time.Time
	DeletedAt time.Time
}

type GetInput struct {
	Actor        domainuser.User
	ConversionID uuid.UUID
}

type DeleteInput struct {
	Actor        domainuser.User
	ViaAgent     bool
	ConversionID uuid.UUID
}
