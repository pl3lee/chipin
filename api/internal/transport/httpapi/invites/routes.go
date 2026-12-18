package invites

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	groupsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/groups"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	PreviewInvite(ctx context.Context, input groupservice.PreviewInviteInput) (groupservice.PreviewInviteOutput, error)
	AcceptInvite(ctx context.Context, input groupservice.AcceptInviteInput) (groupservice.AcceptInviteOutput, error)
}

type Handler struct {
	service         Service
	authService     sharedapi.AuthService
	publicAppOrigin string
}

type InviteGroupBody struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Kind        string `json:"kind"`
	MemberCount int    `json:"member_count"`
}

type PreviewInviteResponseBody struct {
	Group     InviteGroupBody          `json:"group"`
	Claimable []persontransport.Person `json:"claimable"`
}

type PreviewInviteInput struct {
	Authorization string `header:"Authorization"`
	Token         string `path:"token" apicheck:"required"`
}

type PreviewInviteOutput struct {
	Body PreviewInviteResponseBody
}

type AcceptInviteRequestBody struct {
	ClaimPersonID *string `json:"claim_person_id,omitempty"`
}

type AcceptInviteInput struct {
	Authorization string `header:"Authorization"`
	Token         string `path:"token" apicheck:"required"`
	Body          AcceptInviteRequestBody
}

type AcceptInviteOutput struct {
	Body groupsapi.GroupBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService, publicAppOrigin string) {
	h := Handler{service: service, authService: authService, publicAppOrigin: publicAppOrigin}

	preview := map[string]any{
		"group": map[string]any{
			"id": "019d37b7-0001-7aaa-8aaa-000000000020", "name": "Lisbon trip",
			"kind": "trip", "member_count": 3,
		},
		"claimable": []any{map[string]any{
			"id": sharedapi.ExampleUserID, "name": "Grandma", "email": nil,
			"avatar_url": "", "is_placeholder": true,
		}},
	}
	group := map[string]any{
		"id": "019d37b7-0001-7aaa-8aaa-000000000020", "name": "Lisbon trip", "kind": "trip",
		"default_currency": "EUR", "simplify_debts": true, "archived_at": nil,
		"created_at": "2026-03-30T10:00:00Z",
		"members": []any{map[string]any{
			"id": sharedapi.ExampleUserID, "name": "Alex Rivera", "email": "alex@example.com",
			"avatar_url": "", "is_placeholder": false, "default_weight": nil,
		}},
		"invite_url": "https://chipin.example.test/join/example-token",
	}

	huma.Get(api, "/v1/invites/{token}", h.previewInvite, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"token": "example-token"},
		Response:   preview,
	}))
	huma.Post(api, "/v1/invites/{token}/accept", h.acceptInvite, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"token": "example-token"},
		Request:    map[string]any{"claim_person_id": sharedapi.ExampleUserID},
		Response:   group,
	}))
}

func (h Handler) previewInvite(ctx context.Context, input *PreviewInviteInput) (*PreviewInviteOutput, error) {
	if _, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization); err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	result, previewErr := h.service.PreviewInvite(ctx, groupservice.PreviewInviteInput{Token: input.Token})
	if previewErr != nil {
		return nil, groupsapi.MapError(ctx, previewErr)
	}

	claimable := make([]persontransport.Person, 0, len(result.Claimable))
	for _, person := range result.Claimable {
		claimable = append(claimable, persontransport.New(person))
	}

	return &PreviewInviteOutput{Body: PreviewInviteResponseBody{
		Group: InviteGroupBody{
			ID:          result.Group.ID.String(),
			Name:        result.Group.Name,
			Kind:        string(result.Group.Kind),
			MemberCount: len(result.Group.Members),
		},
		Claimable: claimable,
	}}, nil
}

func (h Handler) acceptInvite(ctx context.Context, input *AcceptInviteInput) (*AcceptInviteOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	var claimPersonID uuid.UUID
	if input.Body.ClaimPersonID != nil {
		parsed, parseErr := uuid.Parse(*input.Body.ClaimPersonID)
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "claim_person_id must be a UUID")
		}
		claimPersonID = parsed
	}

	result, acceptErr := h.service.AcceptInvite(ctx, groupservice.AcceptInviteInput{
		User:          authenticated.User,
		Token:         input.Token,
		ClaimPersonID: claimPersonID,
		ViaAgent:      authenticated.ViaAgent(),
	})
	if acceptErr != nil {
		return nil, groupsapi.MapError(ctx, acceptErr)
	}

	return &AcceptInviteOutput{Body: groupsapi.NewGroupBody(result.Group, h.publicAppOrigin)}, nil
}
