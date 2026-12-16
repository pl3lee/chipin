package report

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
	sqlc "github.com/pl3lee/chipin/api/internal/repository/db/sqlc"
)

type ReportRepositoryImpl struct{ queries *sqlc.Queries }

func NewReportRepository(queries *sqlc.Queries) *ReportRepositoryImpl {
	return &ReportRepositoryImpl{queries: queries}
}

func (r *ReportRepositoryImpl) LoadTarget(ctx context.Context, kind domainreport.Kind, targetID, callerID uuid.UUID) (domainreport.Target, error) {
	var target domainreport.Target
	var err error
	switch kind {
	case domainreport.KindComment:
		target, err = r.loadComment(ctx, targetID, callerID)
	case domainreport.KindExpense:
		target, err = r.loadExpense(ctx, targetID, callerID)
	case domainreport.KindPerson:
		target, err = r.loadPerson(ctx, targetID, callerID)
	case domainreport.KindGroup:
		target, err = r.loadGroup(ctx, targetID, callerID)
	default:
		return domainreport.Target{}, domainreport.ErrInvalid
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return domainreport.Target{}, domainreport.ErrNotFound
	}
	if err != nil {
		return domainreport.Target{}, fmt.Errorf("load report target: %w", err)
	}
	return target, nil
}

func (r *ReportRepositoryImpl) loadComment(ctx context.Context, targetID, callerID uuid.UUID) (domainreport.Target, error) {
	expenseID, err := r.queries.GetReportCommentExpenseID(ctx, pgUUID(targetID))
	if err != nil {
		return domainreport.Target{}, err
	}
	accessible, err := r.queries.CanAccessExpense(ctx, sqlc.CanAccessExpenseParams{ExpenseID: expenseID, UserID: pgUUID(callerID)})
	if err != nil {
		return domainreport.Target{}, err
	}
	if !accessible {
		return domainreport.Target{}, domainreport.ErrNotFound
	}
	v, err := r.queries.GetReportCommentSnapshot(ctx, pgUUID(targetID))
	return domainreport.Target{ReportedPersonID: nullableUUID(v.ReportedPersonID), Snapshot: v.Snapshot}, err
}

func (r *ReportRepositoryImpl) loadExpense(ctx context.Context, targetID, callerID uuid.UUID) (domainreport.Target, error) {
	accessible, err := r.queries.CanAccessExpense(ctx, sqlc.CanAccessExpenseParams{ExpenseID: pgUUID(targetID), UserID: pgUUID(callerID)})
	if err != nil {
		return domainreport.Target{}, err
	}
	if !accessible {
		return domainreport.Target{}, domainreport.ErrNotFound
	}
	v, err := r.queries.GetReportExpenseSnapshot(ctx, pgUUID(targetID))
	return domainreport.Target{ReportedPersonID: nullableUUID(v.ReportedPersonID), Snapshot: v.Snapshot}, err
}

func (r *ReportRepositoryImpl) loadPerson(ctx context.Context, targetID, callerID uuid.UUID) (domainreport.Target, error) {
	known, err := r.queries.IsKnownPerson(ctx, sqlc.IsKnownPersonParams{UserID: pgUUID(callerID), PersonID: pgUUID(targetID)})
	if err != nil {
		return domainreport.Target{}, err
	}
	if !known {
		return domainreport.Target{}, domainreport.ErrNotFound
	}
	v, err := r.queries.GetReportPersonSnapshot(ctx, pgUUID(targetID))
	return domainreport.Target{ReportedPersonID: nullableUUID(v.ReportedPersonID), Snapshot: v.Snapshot}, err
}

func (r *ReportRepositoryImpl) loadGroup(ctx context.Context, targetID, callerID uuid.UUID) (domainreport.Target, error) {
	v, err := r.queries.GetReportGroupSnapshot(ctx, sqlc.GetReportGroupSnapshotParams{ID: pgUUID(targetID), UserID: pgUUID(callerID)})
	return domainreport.Target{ReportedPersonID: nullableUUID(v.ReportedPersonID), Snapshot: v.Snapshot}, err
}

func (r *ReportRepositoryImpl) Insert(ctx context.Context, input domainreport.Report) (domainreport.Report, error) {
	id, err := uuid.NewV7()
	if err != nil {
		return domainreport.Report{}, fmt.Errorf("generate report id: %w", err)
	}
	person := pgtype.UUID{}
	if input.ReportedPersonID != nil {
		person = pgUUID(*input.ReportedPersonID)
	}
	created, err := r.queries.CreateContentReport(ctx, sqlc.CreateContentReportParams{ID: pgUUID(id), ReporterID: pgUUID(input.ReporterID), Kind: string(input.Kind), TargetID: pgUUID(input.TargetID), ReportedPersonID: person, Reason: string(input.Reason), Details: input.Details, Snapshot: input.Snapshot})
	if err != nil {
		return domainreport.Report{}, fmt.Errorf("insert report: %w", err)
	}
	input.ID = uuid.UUID(created.ID.Bytes)
	input.CreatedAt = created.CreatedAt.Time
	return input, nil
}
func pgUUID(id uuid.UUID) pgtype.UUID { return pgtype.UUID{Bytes: id, Valid: true} }
func nullableUUID(v pgtype.UUID) *uuid.UUID {
	if !v.Valid {
		return nil
	}
	id := uuid.UUID(v.Bytes)
	return &id
}
