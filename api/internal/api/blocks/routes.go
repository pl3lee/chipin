package blocks

import (
	"context"
	"errors"
	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	persontransport "github.com/pl3lee/chipin/api/internal/api/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	blockservice "github.com/pl3lee/chipin/api/internal/service/block"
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
type listOutput struct {
	Body struct {
		Blocked []persontransport.Person `json:"blocked"`
	}
}
type authInput struct {
	Authorization string `header:"Authorization"`
}
type blockRequest struct {
	PersonID string `json:"person_id" format:"uuid"`
}
type blockInput struct {
	Authorization string `header:"Authorization"`
	Body          blockRequest
}
type unblockInput struct {
	Authorization string `header:"Authorization"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
}
type emptyOutput struct{ Body struct{} }

func RegisterRoutes(api huma.API, s Service, a sharedapi.AuthService) {
	h := Handler{service: s, auth: a}
	example := map[string]any{"id": sharedapi.ExampleUserID, "name": "Sam Chen", "email": "sam@example.com", "avatar_url": "", "is_placeholder": false}
	huma.Get(api, "/v1/blocks", h.list, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Response: map[string]any{"blocked": []any{example}}}))
	huma.Post(api, "/v1/blocks", h.block, func(operation *huma.Operation) { operation.DefaultStatus = 204 }, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Request: map[string]any{"person_id": sharedapi.ExampleUserID}, Response: map[string]any{}}))
	huma.Delete(api, "/v1/blocks/{personId}", h.unblock, func(operation *huma.Operation) { operation.DefaultStatus = 204 }, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{Parameters: map[string]any{"personId": sharedapi.ExampleUserID}, Response: map[string]any{}}))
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
	out := &listOutput{}
	out.Body.Blocked = make([]persontransport.Person, 0, len(res.Blocked))
	for _, u := range res.Blocked {
		out.Body.Blocked = append(out.Body.Blocked, persontransport.New(u))
	}
	return out, nil
}
func (h Handler) block(ctx context.Context, in *blockInput) (*emptyOutput, error) {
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
	return &emptyOutput{}, nil
}
func (h Handler) unblock(ctx context.Context, in *unblockInput) (*emptyOutput, error) {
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
	return &emptyOutput{}, nil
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
