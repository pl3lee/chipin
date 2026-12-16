package report

import (
	"context"
	"github.com/google/uuid"
	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
)

type ReportRepository interface {
	LoadTarget(context.Context, domainreport.Kind, uuid.UUID, uuid.UUID) (domainreport.Target, error)
	Insert(context.Context, domainreport.Report) (domainreport.Report, error)
}
type ReportGateway interface {
	Post(context.Context, domainreport.Report) error
}
