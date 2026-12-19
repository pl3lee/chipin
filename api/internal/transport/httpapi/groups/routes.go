package groups

import (
	"context"
	"fmt"
	"strings"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	ListGroups(ctx context.Context, input groupservice.ListGroupsInput) (groupservice.ListGroupsOutput, error)
	GetGroup(ctx context.Context, input groupservice.GetGroupInput) (groupservice.GetGroupOutput, error)
	CreateGroup(ctx context.Context, input groupservice.CreateGroupInput) (groupservice.CreateGroupOutput, error)
	UpdateGroup(ctx context.Context, input groupservice.UpdateGroupInput) (groupservice.UpdateGroupOutput, error)
	SetArchived(ctx context.Context, input groupservice.SetArchivedInput) (groupservice.SetArchivedOutput, error)
	DeleteGroup(ctx context.Context, input groupservice.DeleteGroupInput) error
	AddMember(ctx context.Context, input groupservice.AddMemberInput) (groupservice.AddMemberOutput, error)
	RemoveMember(ctx context.Context, input groupservice.RemoveMemberInput) error
	RotateInvite(ctx context.Context, input groupservice.RotateInviteInput) (groupservice.RotateInviteOutput, error)
}

type Handler struct {
	service         Service
	authService     sharedapi.AuthService
	publicAppOrigin string
}

type ListGroupsResponseBody struct {
	Groups []GroupBody `json:"groups"`
}

type ListGroupsInput struct {
	Authorization   string `header:"Authorization"`
	IncludeArchived bool   `query:"include_archived"`
}

type ListGroupsOutput struct {
	Body ListGroupsResponseBody
}

type MemberRequestBody struct {
	PersonID *string `json:"person_id,omitempty"`
	Name     string  `json:"name,omitempty"`
	Email    *string `json:"email,omitempty"`
}

type CreateGroupRequestBody struct {
	Name            string              `json:"name" apicheck:"required"`
	Kind            string              `json:"kind,omitempty"`
	DefaultCurrency string              `json:"default_currency" apicheck:"required,currency"`
	Members         []MemberRequestBody `json:"members,omitempty"`
}

type CreateGroupInput struct {
	Authorization string `header:"Authorization"`
	Body          CreateGroupRequestBody
}

type CreateGroupOutput struct {
	Body GroupBody
}

type GetGroupInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
}

type GetGroupOutput struct {
	Body GroupBody
}

type DefaultWeightBody struct {
	PersonID string `json:"person_id"`
	Weight   int32  `json:"weight"`
}

type UpdateGroupRequestBody struct {
	Name            *string              `json:"name,omitempty"`
	Kind            *string              `json:"kind,omitempty"`
	DefaultCurrency *string              `json:"default_currency,omitempty" apicheck:"omitempty,currency"`
	SimplifyDebts   *bool                `json:"simplify_debts,omitempty"`
	DefaultWeights  *[]DefaultWeightBody `json:"default_weights,omitempty"`
}

type UpdateGroupInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	Body          UpdateGroupRequestBody
}

type UpdateGroupOutput struct {
	Body GroupBody
}

type DeleteGroupInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
}

type DeleteGroupOutput struct {
	Body struct{}
}

type SetArchivedInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
}

type SetArchivedOutput struct {
	Body GroupBody
}

type AddMemberInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	Body          MemberRequestBody
}

type AddMemberOutput struct {
	Body GroupMemberBody
}

type RemoveMemberInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
}

type RemoveMemberOutput struct {
	Body struct{}
}

type RotateInviteInput struct {
	Authorization string `header:"Authorization"`
	GroupID       string `path:"groupId" apicheck:"required,uuid_not_nil"`
}

type RotateInviteResponseBody struct {
	InviteURL string `json:"invite_url"`
}

type RotateInviteOutput struct {
	Body RotateInviteResponseBody
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService, publicAppOrigin string) {
	h := Handler{service: service, authService: authService, publicAppOrigin: publicAppOrigin}

	group := map[string]any{
		"id":               "019d37b7-0001-7aaa-8aaa-000000000020",
		"name":             "Lisbon trip",
		"kind":             "trip",
		"default_currency": "EUR",
		"simplify_debts":   true,
		"archived_at":      nil,
		"created_at":       "2026-03-30T10:00:00Z",
		"members": []any{map[string]any{
			"id": sharedapi.ExampleUserID, "name": "Alex Rivera", "email": "alex@example.com",
			"avatar_url": "", "is_placeholder": false, "default_weight": nil,
		}},
		"invite_url": "https://chipin.example.test/join/example-token",
	}

	huma.Get(api, "/v1/groups", h.listGroups, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"groups": []any{group}},
	}))
	huma.Post(api, "/v1/groups", h.createGroup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request: map[string]any{
			"name": "Lisbon trip", "kind": "trip", "default_currency": "EUR",
			"members": []any{map[string]any{"name": "Sam Chen", "email": "sam@example.com"}},
		},
		Response: group,
	}))
	huma.Get(api, "/v1/groups/{groupId}", h.getGroup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Response:   group,
	}))
	huma.Patch(api, "/v1/groups/{groupId}", h.updateGroup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Request:    map[string]any{"name": "Lisbon 2027", "simplify_debts": false},
		Response:   group,
	}))
	huma.Delete(api, "/v1/groups/{groupId}", h.deleteGroup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Response:   map[string]any{},
	}))
	huma.Post(api, "/v1/groups/{groupId}/archive", h.archiveGroup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Response:   group,
	}))
	huma.Post(api, "/v1/groups/{groupId}/unarchive", h.unarchiveGroup, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Response:   group,
	}))
	huma.Post(api, "/v1/groups/{groupId}/members", h.addMember, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Request:    map[string]any{"name": "Sam Chen", "email": "sam@example.com"},
		Response: map[string]any{
			"id": sharedapi.ExampleUserID, "name": "Sam Chen", "email": "sam@example.com",
			"avatar_url": "", "is_placeholder": false, "default_weight": nil,
		},
	}))
	huma.Delete(api, "/v1/groups/{groupId}/members/{personId}", h.removeMember, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID, "personId": sharedapi.ExampleUserID},
		Response:   map[string]any{},
	}))
	huma.Post(api, "/v1/groups/{groupId}/invite/rotate", h.rotateInvite, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"groupId": sharedapi.ExampleUserID},
		Response:   map[string]any{"invite_url": "https://chipin.example.test/join/rotated-token"},
	}))
}

func (h Handler) listGroups(ctx context.Context, input *ListGroupsInput) (*ListGroupsOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	result, listErr := h.service.ListGroups(ctx, groupservice.ListGroupsInput{
		UserID:          authenticated.User.ID,
		IncludeArchived: input.IncludeArchived,
	})
	if listErr != nil {
		return nil, MapError(ctx, listErr)
	}

	groups := make([]GroupBody, 0, len(result.Groups))
	for _, group := range result.Groups {
		groups = append(groups, NewGroupBody(group, h.publicAppOrigin))
	}

	return &ListGroupsOutput{Body: ListGroupsResponseBody{Groups: groups}}, nil
}

func (h Handler) createGroup(ctx context.Context, input *CreateGroupInput) (*CreateGroupOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	members := make([]groupservice.MemberSpec, 0, len(input.Body.Members))
	for _, member := range input.Body.Members {
		spec, parseErr := parseMemberSpec(member)
		if parseErr != nil {
			return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
		}
		members = append(members, spec)
	}

	result, createErr := h.service.CreateGroup(ctx, groupservice.CreateGroupInput{
		User:            authenticated.User,
		Name:            input.Body.Name,
		Kind:            input.Body.Kind,
		DefaultCurrency: input.Body.DefaultCurrency,
		Members:         members,
		ViaAgent:        authenticated.ViaAgent(),
	})
	if createErr != nil {
		return nil, MapError(ctx, createErr)
	}

	return &CreateGroupOutput{Body: NewGroupBody(result.Group, h.publicAppOrigin)}, nil
}

func (h Handler) getGroup(ctx context.Context, input *GetGroupInput) (*GetGroupOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}

	result, getErr := h.service.GetGroup(ctx, groupservice.GetGroupInput{
		UserID:  authenticated.User.ID,
		GroupID: groupID,
	})
	if getErr != nil {
		return nil, MapError(ctx, getErr)
	}

	return &GetGroupOutput{Body: NewGroupBody(result.Group, h.publicAppOrigin)}, nil
}

func (h Handler) updateGroup(ctx context.Context, input *UpdateGroupInput) (*UpdateGroupOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}

	var weights *[]domaingroup.MemberWeight
	if input.Body.DefaultWeights != nil {
		parsed := make([]domaingroup.MemberWeight, 0, len(*input.Body.DefaultWeights))
		for _, weight := range *input.Body.DefaultWeights {
			personID, parseErr := uuid.Parse(weight.PersonID)
			if parseErr != nil {
				return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "default_weights person_id must be a UUID")
			}
			parsed = append(parsed, domaingroup.MemberWeight{PersonID: personID, Weight: weight.Weight})
		}
		weights = &parsed
	}

	result, updateErr := h.service.UpdateGroup(ctx, groupservice.UpdateGroupInput{
		UserID:          authenticated.User.ID,
		GroupID:         groupID,
		Name:            input.Body.Name,
		Kind:            input.Body.Kind,
		DefaultCurrency: input.Body.DefaultCurrency,
		SimplifyDebts:   input.Body.SimplifyDebts,
		DefaultWeights:  weights,
		ViaAgent:        authenticated.ViaAgent(),
	})
	if updateErr != nil {
		return nil, MapError(ctx, updateErr)
	}

	return &UpdateGroupOutput{Body: NewGroupBody(result.Group, h.publicAppOrigin)}, nil
}

func (h Handler) deleteGroup(ctx context.Context, input *DeleteGroupInput) (*DeleteGroupOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}

	if deleteErr := h.service.DeleteGroup(ctx, groupservice.DeleteGroupInput{
		UserID:  authenticated.User.ID,
		GroupID: groupID,
	}); deleteErr != nil {
		return nil, MapError(ctx, deleteErr)
	}

	return &DeleteGroupOutput{}, nil
}

func (h Handler) archiveGroup(ctx context.Context, input *SetArchivedInput) (*SetArchivedOutput, error) {
	return h.setArchived(ctx, input, true)
}

func (h Handler) unarchiveGroup(ctx context.Context, input *SetArchivedInput) (*SetArchivedOutput, error) {
	return h.setArchived(ctx, input, false)
}

func (h Handler) setArchived(ctx context.Context, input *SetArchivedInput, archived bool) (*SetArchivedOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}

	result, updateErr := h.service.SetArchived(ctx, groupservice.SetArchivedInput{
		UserID:   authenticated.User.ID,
		GroupID:  groupID,
		Archived: archived,
		ViaAgent: authenticated.ViaAgent(),
	})
	if updateErr != nil {
		return nil, MapError(ctx, updateErr)
	}

	return &SetArchivedOutput{Body: NewGroupBody(result.Group, h.publicAppOrigin)}, nil
}

func (h Handler) addMember(ctx context.Context, input *AddMemberInput) (*AddMemberOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}
	spec, parseErr := parseMemberSpec(input.Body)
	if parseErr != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, parseErr.Error())
	}

	result, addErr := h.service.AddMember(ctx, groupservice.AddMemberInput{
		UserID:   authenticated.User.ID,
		GroupID:  groupID,
		PersonID: spec.PersonID,
		Name:     spec.Name,
		Email:    spec.Email,
		ViaAgent: authenticated.ViaAgent(),
	})
	if addErr != nil {
		return nil, MapError(ctx, addErr)
	}

	return &AddMemberOutput{Body: newGroupMemberBody(result.Group, result.Member)}, nil
}

func (h Handler) removeMember(ctx context.Context, input *RemoveMemberInput) (*RemoveMemberOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}
	personID, err := uuid.Parse(input.PersonID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person id must be a UUID")
	}

	if removeErr := h.service.RemoveMember(ctx, groupservice.RemoveMemberInput{
		UserID:   authenticated.User.ID,
		GroupID:  groupID,
		PersonID: personID,
		ViaAgent: authenticated.ViaAgent(),
	}); removeErr != nil {
		return nil, MapError(ctx, removeErr)
	}

	return &RemoveMemberOutput{}, nil
}

func (h Handler) rotateInvite(ctx context.Context, input *RotateInviteInput) (*RotateInviteOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	groupID, err := uuid.Parse(input.GroupID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "group id must be a UUID")
	}

	result, rotateErr := h.service.RotateInvite(ctx, groupservice.RotateInviteInput{
		UserID:   authenticated.User.ID,
		GroupID:  groupID,
		ViaAgent: authenticated.ViaAgent(),
	})
	if rotateErr != nil {
		return nil, MapError(ctx, rotateErr)
	}

	return &RotateInviteOutput{Body: RotateInviteResponseBody{
		InviteURL: result.Group.InviteURL(h.publicAppOrigin),
	}}, nil
}

func parseMemberSpec(body MemberRequestBody) (groupservice.MemberSpec, error) {
	personID := strings.TrimSpace(derefString(body.PersonID))
	name := strings.TrimSpace(body.Name)
	if (personID == "") == (name == "") {
		return groupservice.MemberSpec{}, fmt.Errorf("each member needs either person_id or name")
	}

	spec := groupservice.MemberSpec{Name: name}
	if body.Email != nil {
		spec.Email = *body.Email
	}
	if personID != "" {
		parsed, err := uuid.Parse(personID)
		if err != nil {
			return groupservice.MemberSpec{}, fmt.Errorf("person_id must be a UUID")
		}
		spec.PersonID = parsed
	}

	return spec, nil
}

func derefString(value *string) string {
	if value == nil {
		return ""
	}

	return *value
}
