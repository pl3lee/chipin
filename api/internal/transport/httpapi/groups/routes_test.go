package groups_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaingroup "github.com/pl3lee/chipin/api/internal/domain/group"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	groupservice "github.com/pl3lee/chipin/api/internal/service/group"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	groupsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/groups"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const publicAppOrigin = "https://chipin.example.test"

var (
	meID      = uuid.MustParse("0195df03-b401-7000-8000-000000010001")
	friendID  = uuid.MustParse("0195df03-b401-7000-8000-000000010002")
	groupID   = uuid.MustParse("0195df03-b401-7000-8000-000000010003")
	createdAt = time.Date(2026, 3, 30, 10, 0, 0, 0, time.UTC)
)

func newHandler(t *testing.T, service groupsapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		groupsapi.RegisterRoutes(api, service, authService, publicAppOrigin)
	})
}

func newAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: meID, Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true},
	}, nil).Maybe()

	return authSvc
}

func sampleGroup() domaingroup.Group {
	return domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: meID, CreatedAt: createdAt,
		Members: []domaingroup.Member{
			{User: domainuser.User{ID: meID, Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}, DefaultWeight: weightPtr(2)},
			{User: domainuser.User{ID: friendID, Name: "Grandma"}},
		},
	}
}

func sampleGroupBody() groupsapi.GroupBody {
	return groupsapi.GroupBody{
		ID: groupID.String(), Name: "Flat", Kind: "home", DefaultCurrency: "USD",
		SimplifyDebts: true, ArchivedAt: nil, CreatedAt: "2026-03-30T10:00:00Z",
		Members: []groupsapi.GroupMemberBody{
			{
				Person:        persontransport.Person{ID: meID.String(), Name: "Alex Rivera", Email: emailPtr("alex@example.com")},
				DefaultWeight: weightPtr(2),
			},
			{
				Person:        persontransport.Person{ID: friendID.String(), Name: "Grandma", IsPlaceholder: true},
				DefaultWeight: weightPtr(2),
			},
		},
		InviteURL: "https://chipin.example.test/join/invite-token",
	}
}

func TestGroupsRoutes_List(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().ListGroups(mock.Anything, groupservice.ListGroupsInput{UserID: meID, IncludeArchived: true}).Return(groupservice.ListGroupsOutput{
		Groups: []domaingroup.Group{sampleGroup()},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.ListGroupsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups?include_archived=true", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(groupsapi.ListGroupsResponseBody{Groups: []groupsapi.GroupBody{sampleGroupBody()}}, body))
}

func TestGroupsRoutes_Create(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().CreateGroup(mock.Anything, mock.MatchedBy(func(input groupservice.CreateGroupInput) bool {
		return input.User.ID == meID &&
			input.Name == "Lisbon trip" &&
			input.Kind == "trip" &&
			input.DefaultCurrency == "EUR" &&
			len(input.Members) == 2 &&
			input.Members[0].PersonID == friendID &&
			input.Members[1].Name == "Grandma" &&
			input.Members[1].Email == "grandma@example.com"
	})).Return(groupservice.CreateGroupOutput{Group: sampleGroup()}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.GroupBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/groups", map[string]any{
		"name":             "Lisbon trip",
		"kind":             "trip",
		"default_currency": "EUR",
		"members": []any{
			map[string]any{"person_id": friendID.String()},
			map[string]any{"name": "Grandma", "email": "grandma@example.com"},
		},
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(sampleGroupBody(), body))
}

func TestGroupsRoutes_AddMember(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().AddMember(mock.Anything, mock.MatchedBy(func(input groupservice.AddMemberInput) bool {
		return input.UserID == meID && input.GroupID == groupID && input.PersonID == uuid.Nil && input.Name == "Grandma"
	})).Return(groupservice.AddMemberOutput{
		Group:  sampleGroup(),
		Member: domaingroup.Member{User: domainuser.User{ID: friendID, Name: "Grandma"}},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.GroupMemberBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/groups/"+groupID.String()+"/members", map[string]any{
		"name": "Grandma",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(groupsapi.GroupMemberBody{
		Person:        persontransport.Person{ID: friendID.String(), Name: "Grandma", IsPlaceholder: true},
		DefaultWeight: weightPtr(2),
	}, body))
}

func TestGroupsRoutes_DeleteUnsettled(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().DeleteGroup(mock.Anything, groupservice.DeleteGroupInput{UserID: meID, GroupID: groupID}).Return(domaingroup.ErrBalanceNotSettled)

	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/groups/"+groupID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "Every member's balance in this group must be zero.",
		Key:    sharedapi.ErrorKeyBalanceNotSettled,
	}, body))
}

func TestGroupsRoutes_DeleteNotArchived(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().DeleteGroup(mock.Anything, groupservice.DeleteGroupInput{UserID: meID, GroupID: groupID}).Return(domaingroup.ErrGroupNotArchived)

	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/groups/"+groupID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "Archive this group before you delete it.",
		Key:    sharedapi.ErrorKeyGroupNotArchived,
	}, body))
}

func TestGroupsRoutes_DeleteUnsettledMember(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().RemoveMember(mock.Anything, groupservice.RemoveMemberInput{UserID: meID, GroupID: groupID, PersonID: friendID}).Return(&groupservice.BalanceNotSettledError{
		Detail: "Grandma still has a balance in this group (owes USD 3.33). Settle up before removing them.",
	})

	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/groups/"+groupID.String()+"/members/"+friendID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusConflict, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusConflict,
		Title:  "Conflict",
		Detail: "Grandma still has a balance in this group (owes USD 3.33). Settle up before removing them.",
		Key:    sharedapi.ErrorKeyBalanceNotSettled,
	}, body))
}

func TestGroupsRoutes_UpdateNamesMissingDefaultWeightMembers(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().UpdateGroup(mock.Anything, mock.MatchedBy(func(input groupservice.UpdateGroupInput) bool {
		return input.DefaultWeights != nil && len(*input.DefaultWeights) == 1
	})).Return(groupservice.UpdateGroupOutput{}, &groupservice.MissingDefaultWeightMembersError{
		Names: []string{"Grandma"},
	})

	handler := newHandler(t, service, newAuth(t))

	var body sharedapi.ErrorModel
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/groups/"+groupID.String(), map[string]any{
		"default_weights": []any{map[string]any{"person_id": meID.String(), "weight": 2}},
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusUnprocessableEntity, resp.StatusCode)
	require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
		Status: http.StatusUnprocessableEntity,
		Title:  "Unprocessable Entity",
		Detail: "default_weights must include every current member: missing Grandma",
		Key:    sharedapi.ErrorKeyInvalidRequest,
	}, body))
}

func TestGroupsRoutes_RotateInvite(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().RotateInvite(mock.Anything, groupservice.RotateInviteInput{UserID: meID, GroupID: groupID}).Return(groupservice.RotateInviteOutput{
		Group: domaingroup.Group{ID: groupID, InviteToken: "rotated-token"},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.RotateInviteResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/groups/"+groupID.String()+"/invite/rotate", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(groupsapi.RotateInviteResponseBody{InviteURL: "https://chipin.example.test/join/rotated-token"}, body))
}

func TestGroupsRoutes_UpdateForwardsWeights(t *testing.T) {
	t.Parallel()

	service := groupsapi.NewServiceMock(t)
	service.EXPECT().UpdateGroup(mock.Anything, mock.MatchedBy(func(input groupservice.UpdateGroupInput) bool {
		return input.UserID == meID &&
			input.GroupID == groupID &&
			input.Name != nil && *input.Name == "Renamed" &&
			input.SimplifyDebts != nil && !*input.SimplifyDebts &&
			input.DefaultWeights != nil &&
			cmp.Equal([]domaingroup.MemberWeight{{PersonID: friendID, Weight: 3}}, *input.DefaultWeights)
	})).Return(groupservice.UpdateGroupOutput{Group: sampleGroup()}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.GroupBody
	resp := apitest.DoJSON(t, handler, http.MethodPatch, "/v1/groups/"+groupID.String(), map[string]any{
		"name":            "Renamed",
		"simplify_debts":  false,
		"default_weights": []any{map[string]any{"person_id": friendID.String(), "weight": 3}},
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(sampleGroupBody(), body))
}

func emailPtr(value string) *string {
	return &value
}

func weightPtr(value int32) *int32 {
	return &value
}

func TestGroupsRoutes_GetEffectiveDefaultWeights(t *testing.T) {
	t.Parallel()

	deletedID := uuid.MustParse("0195df03-b401-7000-8000-000000010004")
	deletedUser := domainuser.User{ID: deletedID, Name: "Deleted user", DeletedAt: createdAt}
	group := domaingroup.Group{
		ID: groupID, Name: "Flat", Kind: domaingroup.KindHome, DefaultCurrency: "USD",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: meID, CreatedAt: createdAt,
		Members: []domaingroup.Member{
			{User: domainuser.User{ID: meID, Name: "Alex Rivera", Email: "alex@example.com", HasIdentity: true}, DefaultWeight: weightPtr(3)},
			{User: domainuser.User{ID: friendID, Name: "Grandma"}},
			{User: deletedUser, DefaultWeight: weightPtr(9)},
		},
	}
	service := groupsapi.NewServiceMock(t)
	service.EXPECT().GetGroup(mock.Anything, groupservice.GetGroupInput{UserID: meID, GroupID: groupID}).Return(groupservice.GetGroupOutput{Group: group}, nil)
	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.GroupBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/groups/"+groupID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(groupsapi.GroupBody{
		ID: groupID.String(), Name: "Flat", Kind: "home", DefaultCurrency: "USD",
		SimplifyDebts: true, ArchivedAt: nil, CreatedAt: "2026-03-30T10:00:00Z",
		InviteURL: "https://chipin.example.test/join/invite-token",
		Members: []groupsapi.GroupMemberBody{
			{Person: persontransport.New(group.Members[0].User), DefaultWeight: weightPtr(3)},
			{Person: persontransport.New(group.Members[1].User), DefaultWeight: weightPtr(3)},
			{Person: persontransport.New(group.Members[2].User), DefaultWeight: nil},
		},
	}, body))
}
