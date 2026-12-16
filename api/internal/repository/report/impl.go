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
	var person pgtype.UUID
	var snapshot string
	var err error
	switch kind {
	case domainreport.KindComment:
		v, e := r.queries.GetReportCommentSnapshot(ctx, sqlc.GetReportCommentSnapshotParams{ID: pgUUID(targetID), UserID: pgUUID(callerID)})
		person = v.ReportedPersonID
		snapshot = v.Snapshot
		err = e
	case domainreport.KindExpense:
		v, e := r.queries.GetReportExpenseSnapshot(ctx, sqlc.GetReportExpenseSnapshotParams{ID: pgUUID(targetID), UserID: pgUUID(callerID)})
		person = v.ReportedPersonID
		snapshot = v.Snapshot
		err = e
	case domainreport.KindPerson:
		v, e := r.queries.GetReportPersonSnapshot(ctx, sqlc.GetReportPersonSnapshotParams{ID: pgUUID(targetID), Column2: pgUUID(callerID)})
		person = v.ReportedPersonID
		snapshot = v.Snapshot
		err = e
	case domainreport.KindGroup:
		v, e := r.queries.GetReportGroupSnapshot(ctx, sqlc.GetReportGroupSnapshotParams{ID: pgUUID(targetID), UserID: pgUUID(callerID)})
		person = v.ReportedPersonID
		snapshot = v.Snapshot
		err = e
	default:
		return domainreport.Target{}, domainreport.ErrInvalid
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return domainreport.Target{}, domainreport.ErrNotFound
	}
	if err != nil {
		return domainreport.Target{}, fmt.Errorf("load report target: %w", err)
	}
	return domainreport.Target{ReportedPersonID: nullableUUID(person), Snapshot: snapshot}, nil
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
