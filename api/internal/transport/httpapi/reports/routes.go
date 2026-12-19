package reports

import (
	"context"
	"errors"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainreport "github.com/pl3lee/chipin/api/internal/domain/report"
	reportservice "github.com/pl3lee/chipin/api/internal/service/report"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	Create(context.Context, reportservice.CreateInput) (domainreport.Report, error)
}
type Handler struct {
	service Service
	auth    sharedapi.AuthService
}
type CreateReportRequestBody struct {
	Kind     domainreport.Kind   `json:"kind" enum:"comment,expense,person,group"`
	TargetID string              `json:"target_id" format:"uuid"`
	Reason   domainreport.Reason `json:"reason" enum:"spam,harassment,hate,sexual,violence,other"`
	Details  string              `json:"details,omitempty"`
}
type createInput struct {
	Authorization string `header:"Authorization"`
	Body          CreateReportRequestBody
}
type CreateReportResponseBody struct {
	ID        string    `json:"id"`
	CreatedAt time.Time `json:"created_at"`
}
type createOutput struct{ Body CreateReportResponseBody }

func RegisterRoutes(api huma.API, service Service, auth sharedapi.AuthService) {
	h := Handler{service: service, auth: auth}
	huma.Post(api, "/v1/reports", h.create, func(operation *huma.Operation) { operation.DefaultStatus = 201 }, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Request: map[string]any{"kind": "comment", "target_id": "019d37b7-0003-7aaa-8aaa-000000000040", "reason": "spam", "details": "Please review this content."}, Response: map[string]any{"id": "019d37b7-0004-7aaa-8aaa-000000000050", "created_at": "2026-12-16T12:00:00Z"}}))
}
func (h Handler) create(ctx context.Context, in *createInput) (*createOutput, error) {
	principal, err := sharedapi.AuthenticateMixed(ctx, h.auth, in.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(in); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}
	targetID, err := uuid.Parse(in.Body.TargetID)
	if err != nil || targetID == uuid.Nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "target_id must be a UUID")
	}
	created, err := h.service.Create(ctx, reportservice.CreateInput{ReporterID: principal.User.ID, Kind: in.Body.Kind, TargetID: targetID, Reason: in.Body.Reason, Details: in.Body.Details})
	if err != nil {
		return nil, mapError(ctx, err)
	}
	return &createOutput{Body: CreateReportResponseBody{ID: created.ID.String(), CreatedAt: created.CreatedAt}}, nil
}
func mapError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainreport.ErrNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "report target not found")
	case errors.Is(err, domainreport.ErrCannotReportSelf):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyCannotReportSelf, "you cannot report yourself")
	case errors.Is(err, domainreport.ErrInvalid):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "report is invalid")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
