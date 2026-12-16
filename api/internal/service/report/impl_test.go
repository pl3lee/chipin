package report

import (
	"context"
	"strings"
	"testing"

	"github.com/google/uuid"
	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
	"github.com/stretchr/testify/require"
)

type noopGateway struct{}

func (noopGateway) Post(context.Context, domainreport.Report) error { return nil }

func TestCreateRejectsSelfReportsWithoutInsert(t *testing.T) {
	for _, kind := range []domainreport.Kind{domainreport.KindComment, domainreport.KindPerson} {
		t.Run(string(kind), func(t *testing.T) {
			ctx := context.Background()
			id := uuid.New()
			repo := NewReportRepositoryMock(t)
			repo.On("LoadTarget", ctx, kind, id, id).Return(domainreport.Target{ReportedPersonID: &id, Snapshot: "text"}, nil)
			_, err := NewReportService(repo, noopGateway{}).Create(ctx, CreateInput{ReporterID: id, Kind: kind, TargetID: id, Reason: domainreport.ReasonSpam})
			require.ErrorIs(t, err, domainreport.ErrCannotReportSelf)
		})
	}
}

func TestCreateDetailsRuneLimitAndTrim(t *testing.T) {
	ctx := context.Background()
	id := uuid.New()
	target := uuid.New()
	repo := NewReportRepositoryMock(t)
	svc := NewReportService(repo, noopGateway{})
	_, err := svc.Create(ctx, CreateInput{ReporterID: id, Kind: domainreport.KindGroup, TargetID: target, Reason: domainreport.ReasonOther, Details: strings.Repeat("界", 1001)})
	require.ErrorIs(t, err, domainreport.ErrInvalid)
	repo.On("LoadTarget", ctx, domainreport.KindGroup, target, id).Return(domainreport.Target{Snapshot: "snapshot"}, nil)
	repo.On("Insert", ctx, domainreport.Report{ReporterID: id, Kind: domainreport.KindGroup, TargetID: target, Reason: domainreport.ReasonOther, Details: strings.Repeat("界", 1000), Snapshot: "snapshot"}).Return(domainreport.Report{ReporterID: id, Kind: domainreport.KindGroup, TargetID: target, Reason: domainreport.ReasonOther, Details: strings.Repeat("界", 1000), Snapshot: "snapshot"}, nil)
	_, err = svc.Create(ctx, CreateInput{ReporterID: id, Kind: domainreport.KindGroup, TargetID: target, Reason: domainreport.ReasonOther, Details: "  " + strings.Repeat("界", 1000) + "  "})
	require.NoError(t, err)
}

func TestCreateRejectsUnknownKindAndReason(t *testing.T) {
	svc := NewReportService(NewReportRepositoryMock(t), noopGateway{})
	id := uuid.New()
	_, err := svc.Create(context.Background(), CreateInput{ReporterID: id, Kind: "unknown", TargetID: uuid.New(), Reason: domainreport.ReasonSpam})
	require.ErrorIs(t, err, domainreport.ErrInvalid)
	_, err = svc.Create(context.Background(), CreateInput{ReporterID: id, Kind: domainreport.KindGroup, TargetID: uuid.New(), Reason: "unknown"})
	require.ErrorIs(t, err, domainreport.ErrInvalid)
}
