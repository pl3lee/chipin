// Package conversion persists recorded currency conversions: the conversion
// row, its ledger legs and the snapshot every reader shows.
package conversion

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainactivity "github.com/pl3lee/chipin/api/internal/domain/activity"
	domainconversion "github.com/pl3lee/chipin/api/internal/domain/conversion"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	activityrepo "github.com/pl3lee/chipin/api/internal/repository/activity"
	repositorydb "github.com/pl3lee/chipin/api/internal/repository/db"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
	"github.com/pl3lee/chipin/api/internal/repository/ledgerentries"
)

type ConversionRepositoryImpl struct {
	queries    *sqlc.Queries
	transactor repositorydb.Transactor
	activities *activityrepo.ActivityRepositoryImpl
	entries    *ledgerentries.LedgerEntryRepositoryImpl
}

func NewConversionRepository(
	queries *sqlc.Queries,
	transactor repositorydb.Transactor,
	activities *activityrepo.ActivityRepositoryImpl,
	entries *ledgerentries.LedgerEntryRepositoryImpl,
) *ConversionRepositoryImpl {
	return &ConversionRepositoryImpl{queries: queries, transactor: transactor, activities: activities, entries: entries}
}

// CreateConversion runs build inside one transaction that holds the scope's
// conversion lock, so the balances it reads cannot move between the read and the
// write, then stores the conversion, its legs and its activity.
func (r *ConversionRepositoryImpl) CreateConversion(
	ctx context.Context,
	scope domainconversion.ScopeRef,
	build domainconversion.BuildFunc,
) (domainconversion.Conversion, error) {
	var stored domainconversion.Conversion

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		if err := queries.LockConversionScope(ctx, scope.LockKey()); err != nil {
			return err
		}
		record, buildErr := build(ctx, r.entries.WithQueries(queries))
		if buildErr != nil {
			return buildErr
		}
		conversion := record.Conversion
		rates, marshalErr := json.Marshal(conversion.Table.Quotes)
		if marshalErr != nil {
			return fmt.Errorf("marshal conversion rates: %w", marshalErr)
		}
		snapshot, marshalErr := marshalLegs(conversion.Legs)
		if marshalErr != nil {
			return marshalErr
		}
		row, createErr := queries.CreateConversion(ctx, sqlc.CreateConversionParams{
			ID:              pgtypeUUID(conversion.ID),
			GroupID:         pgtypeUUID(conversion.GroupID),
			PersonLowID:     pgtypeUUID(lowPerson(conversion)),
			PersonHighID:    pgtypeUUID(highPerson(conversion)),
			Currency:        conversion.Target.String(),
			Rates:           rates,
			RatesDate:       conversion.Table.Date,
			Legs:            snapshot,
			CreatedByUserID: pgtypeUUID(conversion.CreatedBy.ID),
			CreatedAt:       pgtypeTimestamptz(conversion.CreatedAt),
		})
		if createErr != nil {
			return createErr
		}
		for _, leg := range record.Legs {
			if insertErr := insertLeg(ctx, queries, leg); insertErr != nil {
				return insertErr
			}
		}
		if err := queries.SetConversionPrimaryExpense(ctx, sqlc.SetConversionPrimaryExpenseParams{
			PrimaryExpenseID: pgtypeUUID(conversion.PrimaryExpenseID),
			ID:               pgtypeUUID(conversion.ID),
		}); err != nil {
			return err
		}
		if _, err := r.activities.RecordTx(ctx, queries, record.Activity); err != nil {
			return fmt.Errorf("record conversion activity: %w", err)
		}
		created, convertErr := toDomain(row)
		created.PrimaryExpenseID = conversion.PrimaryExpenseID
		stored = created
		return convertErr
	})
	if txErr != nil {
		return domainconversion.Conversion{}, fmt.Errorf("create conversion: %w", txErr)
	}

	return stored, nil
}

func (r *ConversionRepositoryImpl) GetConversion(ctx context.Context, conversionID uuid.UUID) (domainconversion.Conversion, error) {
	row, err := r.queries.GetConversion(ctx, pgtypeUUID(conversionID))
	if errors.Is(err, pgx.ErrNoRows) {
		return domainconversion.Conversion{}, fmt.Errorf("get conversion: %w", domainconversion.ErrConversionNotFound)
	}
	if err != nil {
		return domainconversion.Conversion{}, fmt.Errorf("get conversion: %w", err)
	}

	return toDomain(row)
}

// SetConversionDeleted soft deletes or restores a conversion's legs with the
// conversion itself, so the ledger and the record always agree.
func (r *ConversionRepositoryImpl) SetConversionDeleted(ctx context.Context, input domainconversion.Deletion, record domainactivity.NewActivity) (domainconversion.Conversion, error) {
	var stored domainconversion.Conversion

	txErr := r.transactor.InTx(ctx, r.queries, func(queries *sqlc.Queries) error {
		existing, err := queries.GetConversion(ctx, pgtypeUUID(input.ConversionID))
		if errors.Is(err, pgx.ErrNoRows) {
			return domainconversion.ErrConversionNotFound
		}
		if err != nil {
			return err
		}
		if err := queries.LockConversionScope(ctx, storedScope(existing).LockKey()); err != nil {
			return err
		}
		deletedAt := pgtype.Timestamptz{}
		if input.Deleted {
			deletedAt = pgtypeTimestamptz(input.DeletedAt)
		}
		row, err := queries.SetConversionDeleted(ctx, sqlc.SetConversionDeletedParams{
			DeletedAt: deletedAt,
			ID:        pgtypeUUID(input.ConversionID),
		})
		if errors.Is(err, pgx.ErrNoRows) {
			return domainconversion.ErrConversionNotFound
		}
		if err != nil {
			return err
		}
		if err := queries.SetConversionExpenseDeleted(ctx, sqlc.SetConversionExpenseDeletedParams{
			DeletedAt:    deletedAt,
			UpdatedAt:    pgtypeTimestamptz(input.UpdatedAt),
			ConversionID: pgtypeUUID(input.ConversionID),
		}); err != nil {
			return err
		}
		if _, err := r.activities.RecordTx(ctx, queries, record); err != nil {
			return fmt.Errorf("record conversion activity: %w", err)
		}
		stored, err = toDomain(row)
		return err
	})
	if txErr != nil {
		return domainconversion.Conversion{}, fmt.Errorf("set conversion deleted: %w", txErr)
	}

	return stored, nil
}

func insertLeg(ctx context.Context, queries *sqlc.Queries, leg domainexpense.Expense) error {
	_, err := queries.CreateExpense(ctx, sqlc.CreateExpenseParams{
		ID:                  pgtypeUUID(leg.ID),
		GroupID:             pgtypeUUID(leg.GroupID),
		Kind:                string(leg.Kind),
		Description:         leg.Description,
		Category:            string(leg.Category),
		Currency:            leg.Currency.String(),
		TotalMinor:          leg.TotalMinor,
		SplitMethod:         string(leg.SplitMethod),
		ExtrasMinor:         leg.ExtrasMinor,
		ExpenseDate:         leg.Date,
		Notes:               leg.Notes,
		RecurringScheduleID: pgtype.UUID{},
		ConversionID:        pgtypeUUID(leg.ConversionID),
		CreatedByUserID:     pgtypeUUID(leg.CreatedBy.ID),
		UpdatedByUserID:     pgtypeUUID(leg.UpdatedBy.ID),
		CreatedAt:           pgtypeTimestamptz(leg.CreatedAt),
		UpdatedAt:           pgtypeTimestamptz(leg.UpdatedAt),
	})
	if err != nil {
		return err
	}
	for _, payer := range leg.Payers {
		if err := queries.CreateExpensePayer(ctx, sqlc.CreateExpensePayerParams{
			ExpenseID: pgtypeUUID(leg.ID),
			UserID:    pgtypeUUID(payer.Person.ID),
			PaidMinor: payer.PaidMinor,
		}); err != nil {
			return err
		}
	}
	for _, share := range leg.Shares {
		if err := queries.CreateExpenseShare(ctx, sqlc.CreateExpenseShareParams{
			ExpenseID: pgtypeUUID(leg.ID),
			UserID:    pgtypeUUID(share.Person.ID),
			OwedMinor: share.OwedMinor,
		}); err != nil {
			return err
		}
	}

	return nil
}

// storedScope is the scope a stored conversion locked when it was written, so
// undoing or restoring it serializes with a conversion of the same scope.
func storedScope(row sqlc.CurrencyConversion) domainconversion.ScopeRef {
	if !row.GroupID.Valid {
		return domainconversion.ScopeRef{
			Kind:      domainconversion.ScopeDirect,
			PersonIDs: []uuid.UUID{uuidFromPgtype(row.PersonLowID), uuidFromPgtype(row.PersonHighID)},
		}
	}

	return domainconversion.ScopeRef{Kind: domainconversion.ScopeGroup, GroupID: uuidFromPgtype(row.GroupID)}
}

func lowPerson(conversion domainconversion.Conversion) uuid.UUID {
	if len(conversion.PersonIDs) < 2 {
		return uuid.Nil
	}

	return conversion.PersonIDs[0]
}

func highPerson(conversion domainconversion.Conversion) uuid.UUID {
	if len(conversion.PersonIDs) < 2 {
		return uuid.Nil
	}

	return conversion.PersonIDs[1]
}

func toDomain(row sqlc.CurrencyConversion) (domainconversion.Conversion, error) {
	legs, err := unmarshalLegs(row.Legs)
	if err != nil {
		return domainconversion.Conversion{}, err
	}
	rates := make(map[money.Currency]string)
	if len(row.Rates) > 0 {
		quotes := make(map[string]string)
		if err := json.Unmarshal(row.Rates, &quotes); err != nil {
			return domainconversion.Conversion{}, fmt.Errorf("unmarshal conversion rates: %w", err)
		}
		for currency, quote := range quotes {
			rates[money.Currency(currency)] = quote
		}
	}
	personIDs := make([]uuid.UUID, 0, 2)
	if low := uuidFromPgtype(row.PersonLowID); low != uuid.Nil {
		personIDs = append(personIDs, low, uuidFromPgtype(row.PersonHighID))
	}
	scope := domainconversion.ScopeDirect
	if row.GroupID.Valid {
		scope = domainconversion.ScopeGroup
	}

	return domainconversion.Conversion{
		ID:               uuidFromPgtype(row.ID),
		Scope:            scope,
		GroupID:          uuidFromPgtype(row.GroupID),
		PersonIDs:        personIDs,
		Target:           money.Currency(row.Currency),
		Table:            domainconversion.Table{Base: money.Currency(row.Currency), Date: row.RatesDate, Quotes: rates},
		PrimaryExpenseID: uuidFromPgtype(row.PrimaryExpenseID),
		Legs:             legs,
		CreatedBy:        domainuserID(row.CreatedByUserID),
		CreatedAt:        timeFromPgtype(row.CreatedAt),
		DeletedAt:        timeFromPgtype(row.DeletedAt),
	}, nil
}

type legRecord struct {
	PersonID string           `json:"person_id"`
	From     []legMoneyRecord `json:"from"`
	To       legMoneyRecord   `json:"to"`
}

type legMoneyRecord struct {
	Currency    string `json:"currency"`
	AmountMinor int64  `json:"amount_minor"`
}

func marshalLegs(legs []domainconversion.Leg) ([]byte, error) {
	records := make([]legRecord, 0, len(legs))
	for _, leg := range legs {
		from := make([]legMoneyRecord, 0, len(leg.From))
		for _, amount := range leg.From {
			from = append(from, legMoneyRecord{Currency: amount.Currency.String(), AmountMinor: amount.AmountMinor})
		}
		records = append(records, legRecord{
			PersonID: leg.PersonID.String(),
			From:     from,
			To:       legMoneyRecord{Currency: leg.To.Currency.String(), AmountMinor: leg.To.AmountMinor},
		})
	}
	marshalled, err := json.Marshal(records)
	if err != nil {
		return nil, fmt.Errorf("marshal conversion legs: %w", err)
	}

	return marshalled, nil
}

func unmarshalLegs(payload []byte) ([]domainconversion.Leg, error) {
	if len(payload) == 0 {
		return []domainconversion.Leg{}, nil
	}
	records := make([]legRecord, 0)
	if err := json.Unmarshal(payload, &records); err != nil {
		return nil, fmt.Errorf("unmarshal conversion legs: %w", err)
	}
	legs := make([]domainconversion.Leg, 0, len(records))
	for _, record := range records {
		personID, err := uuid.Parse(record.PersonID)
		if err != nil {
			return nil, fmt.Errorf("unmarshal conversion leg person: %w", err)
		}
		from := make([]money.Money, 0, len(record.From))
		for _, amount := range record.From {
			from = append(from, money.Money{Currency: money.Currency(amount.Currency), AmountMinor: amount.AmountMinor})
		}
		legs = append(legs, domainconversion.Leg{
			PersonID: personID,
			From:     from,
			To:       money.Money{Currency: money.Currency(record.To.Currency), AmountMinor: record.To.AmountMinor},
		})
	}

	return legs, nil
}

func pgtypeUUID(value uuid.UUID) pgtype.UUID {
	if value == uuid.Nil {
		return pgtype.UUID{}
	}

	return pgtype.UUID{Bytes: value, Valid: true}
}

func uuidFromPgtype(value pgtype.UUID) uuid.UUID {
	if !value.Valid {
		return uuid.Nil
	}

	return uuid.UUID(value.Bytes)
}

func pgtypeTimestamptz(value time.Time) pgtype.Timestamptz {
	return pgtype.Timestamptz{Time: value, Valid: true}
}

func timeFromPgtype(value pgtype.Timestamptz) time.Time {
	if !value.Valid {
		return time.Time{}
	}

	return value.Time
}

func domainuserID(value pgtype.UUID) domainuser.User {
	return domainuser.User{ID: uuidFromPgtype(value)}
}
