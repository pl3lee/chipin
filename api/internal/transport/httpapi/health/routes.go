package health

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Handler struct{}

type HealthzBody struct {
	Status string `json:"status"`
}

type HealthzOutput struct {
	Body HealthzBody
}

func RegisterRoutes(api huma.API) {
	h := Handler{}
	huma.Get(api, "/healthz", h.healthz, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"status": "ok"},
	}))
}

func (Handler) healthz(context.Context, *struct{}) (*HealthzOutput, error) {
	out := &HealthzOutput{}
	out.Body.Status = "ok"
	return out, nil
}
