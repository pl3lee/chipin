package blocks

import (
	"context"
	"errors"
	"net/http"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	blockservice "github.com/pl3lee/chipin/api/internal/service/block"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	List(context.Context, blockservice.ListInput) (blockservice.ListOutput, error)
	Block(context.Context, blockservice.BlockInput) error
	Unblock(context.Context, blockservice.BlockInput) error
}
type Handler struct {
	service Service
	auth    sharedapi.AuthService
}
type ListBlocksResponseBody struct {
	Blocked []persontransport.Person `json:"blocked"`
}
type listOutput struct{ Body ListBlocksResponseBody }
type authInput struct {
	Authorization string `header:"Authorization"`
}
type BlockPersonRequestBody struct {
	PersonID string `json:"person_id" format:"uuid"`
}
type blockInput struct {
	Authorization string `header:"Authorization"`
	Body          BlockPersonRequestBody
}
type unblockInput struct {
	Authorization string `header:"Authorization"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
}
type noContentOutput struct{}

func RegisterRoutes(api huma.API, s Service, a sharedapi.AuthService) {
	h := Handler{service: s, auth: a}
	example := map[string]any{"id": sharedapi.ExampleUserID, "name": "Sam Chen", "email": "sam@example.com", "avatar_url": "", "is_placeholder": false}
	huma.Get(api, "/v1/blocks", h.list, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Response: map[string]any{"blocked": []any{example}}}))
	blockOperation := huma.Operation{Method: http.MethodPost, Path: "/v1/blocks", DefaultStatus: http.StatusNoContent}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Request: map[string]any{"person_id": sharedapi.ExampleUserID}})(&blockOperation)
	huma.Register(api, blockOperation, h.block)
	unblockOperation := huma.Operation{Method: http.MethodDelete, Path: "/v1/blocks/{personId}", DefaultStatus: http.StatusNoContent}
	sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Parameters: map[string]any{"personId": sharedapi.ExampleUserID}})(&unblockOperation)
	huma.Register(api, unblockOperation, h.unblock)
}
func (h Handler) list(ctx context.Context, in *authInput) (*listOutput, error) {
	p, e := sharedapi.AuthenticateMixed(ctx, h.auth, in.Authorization)
	if e != nil {
		return nil, e
	}
	res, e := h.service.List(ctx, blockservice.ListInput{BlockerID: p.User.ID})
	if e != nil {
		return nil, sharedapi.InternalError(ctx, e)
	}
	out := &listOutput{Body: ListBlocksResponseBody{}}
	out.Body.Blocked = make([]persontransport.Person, 0, len(res.Blocked))
	for _, u := range res.Blocked {
		out.Body.Blocked = append(out.Body.Blocked, persontransport.New(u))
	}
	return out, nil
}
func (h Handler) block(ctx context.Context, in *blockInput) (*noContentOutput, error) {
	p, e := sharedapi.AuthenticateMixed(ctx, h.auth, in.Authorization)
	if e != nil {
		return nil, e
	}
	id, e := uuid.Parse(in.Body.PersonID)
	if e != nil || id == uuid.Nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person_id must be a UUID")
	}
	if e = h.service.Block(ctx, blockservice.BlockInput{BlockerID: p.User.ID, PersonID: id}); e != nil {
		return nil, mapError(ctx, e)
	}
	return &noContentOutput{}, nil
}
func (h Handler) unblock(ctx context.Context, in *unblockInput) (*noContentOutput, error) {
	p, e := sharedapi.AuthenticateMixed(ctx, h.auth, in.Authorization)
	if e != nil {
		return nil, e
	}
	id, e := uuid.Parse(in.PersonID)
	if e != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "personId must be a UUID")
	}
	if e = h.service.Unblock(ctx, blockservice.BlockInput{BlockerID: p.User.ID, PersonID: id}); e != nil {
		return nil, sharedapi.InternalError(ctx, e)
	}
	return &noContentOutput{}, nil
}
func mapError(ctx context.Context, e error) error {
	switch {
	case errors.Is(e, domainblock.ErrNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	case errors.Is(e, domainblock.ErrCannotBlock):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyCannotBlock, "you cannot block this person")
	default:
		return sharedapi.InternalError(ctx, e)
	}
}
