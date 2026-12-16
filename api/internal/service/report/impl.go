package report

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
)

type ReportServiceImpl struct {
	repository ReportRepository
	gateway    ReportGateway
}

func NewReportService(repository ReportRepository, gateway ReportGateway) *ReportServiceImpl {
	return &ReportServiceImpl{repository: repository, gateway: gateway}
}

type CreateInput struct {
	ReporterID uuid.UUID
	Kind       domainreport.Kind
	TargetID   uuid.UUID
	Reason     domainreport.Reason
	Details    string
}

func (s *ReportServiceImpl) Create(ctx context.Context, in CreateInput) (domainreport.Report, error) {
	if !in.Kind.Valid() || !in.Reason.Valid() {
		return domainreport.Report{}, domainreport.ErrInvalid
	}
	details := strings.TrimSpace(in.Details)
	if utf8.RuneCountInString(details) > 1000 {
		return domainreport.Report{}, domainreport.ErrInvalid
	}
	if in.Kind == domainreport.KindPerson && in.TargetID == in.ReporterID {
		return domainreport.Report{}, domainreport.ErrCannotReportSelf
	}
	target, err := s.repository.LoadTarget(ctx, in.Kind, in.TargetID, in.ReporterID)
	if err != nil {
		return domainreport.Report{}, fmt.Errorf("load report target: %w", err)
	}
	if target.ReportedPersonID != nil && *target.ReportedPersonID == in.ReporterID && (in.Kind == domainreport.KindComment || in.Kind == domainreport.KindPerson) {
		return domainreport.Report{}, domainreport.ErrCannotReportSelf
	}
	created, err := s.repository.Insert(ctx, domainreport.Report{ReporterID: in.ReporterID, Kind: in.Kind, TargetID: in.TargetID, Reason: in.Reason, Details: details, ReportedPersonID: target.ReportedPersonID, Snapshot: target.Snapshot})
	if err != nil {
		return domainreport.Report{}, fmt.Errorf("create report: %w", err)
	}
	slog.InfoContext(ctx, "content report created", "id", created.ID, "kind", created.Kind, "reason", created.Reason)
	go func() {
		if err := s.gateway.Post(context.Background(), created); err != nil {
			slog.Warn("report webhook failed", "report_id", created.ID, "error", err.Error())
		}
	}()
	return created, nil
}
