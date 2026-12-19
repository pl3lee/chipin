package invites_test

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
	invitesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/invites"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

const publicAppOrigin = "https://chipin.example.test"

var (
	meID          = uuid.MustParse("0195df03-b401-7000-8000-000000020001")
	placeholderID = uuid.MustParse("0195df03-b401-7000-8000-000000020002")
	groupID       = uuid.MustParse("0195df03-b401-7000-8000-000000020003")
	createdAt     = time.Date(2026, 3, 30, 10, 0, 0, 0, time.UTC)
)

func newHandler(t *testing.T, service invitesapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		invitesapi.RegisterRoutes(api, service, authService, publicAppOrigin)
	})
}

func newAuth(t *testing.T) *sharedapi.AuthServiceMock {
	t.Helper()

	authSvc := sharedapi.NewAuthServiceMock(t)
	authSvc.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{
		User: domainuser.User{ID: meID, Name: "Alex Rivera", HasIdentity: true},
	}, nil).Maybe()

	return authSvc
}

func TestInvitesRoutes_Preview(t *testing.T) {
	t.Parallel()

	group := domaingroup.Group{
		ID: groupID, Name: "Lisbon trip", Kind: domaingroup.KindTrip,
		Members: []domaingroup.Member{{User: domainuser.User{ID: meID}}, {User: domainuser.User{ID: placeholderID, Name: "Grandma"}}},
	}
	service := invitesapi.NewServiceMock(t)
	service.EXPECT().PreviewInvite(mock.Anything, groupservice.PreviewInviteInput{Token: "invite-token"}).Return(groupservice.PreviewInviteOutput{
		Group:     group,
		Claimable: []domainuser.User{{ID: placeholderID, Name: "Grandma"}},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body invitesapi.PreviewInviteResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/invites/invite-token", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(invitesapi.PreviewInviteResponseBody{
		Group: invitesapi.InviteGroupBody{ID: groupID.String(), Name: "Lisbon trip", Kind: "trip", MemberCount: 2},
		Claimable: []persontransport.Person{
			{ID: placeholderID.String(), Name: "Grandma", Email: nil, AvatarURL: "", IsPlaceholder: true},
		},
	}, body))
}

func TestInvitesRoutes_AcceptClaim(t *testing.T) {
	t.Parallel()

	group := domaingroup.Group{
		ID: groupID, Name: "Lisbon trip", Kind: domaingroup.KindTrip, DefaultCurrency: "EUR",
		SimplifyDebts: true, InviteToken: "invite-token", CreatedByUserID: meID, CreatedAt: createdAt,
		Members: []domaingroup.Member{{User: domainuser.User{ID: meID, Name: "Alex Rivera", HasIdentity: true}}},
	}
	service := invitesapi.NewServiceMock(t)
	service.EXPECT().AcceptInvite(mock.Anything, mock.MatchedBy(func(input groupservice.AcceptInviteInput) bool {
		return input.User.ID == meID && input.Token == "invite-token" && input.ClaimPersonID == placeholderID
	})).Return(groupservice.AcceptInviteOutput{Group: group}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body groupsapi.GroupBody
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/invites/invite-token/accept", map[string]any{
		"claim_person_id": placeholderID.String(),
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(groupsapi.GroupBody{
		ID: groupID.String(), Name: "Lisbon trip", Kind: "trip", DefaultCurrency: "EUR",
		SimplifyDebts: true, ArchivedAt: nil, CreatedAt: "2026-03-30T10:00:00Z",
		Members: []groupsapi.GroupMemberBody{{
			Person:        persontransport.Person{ID: meID.String(), Name: "Alex Rivera", Email: nil, IsPlaceholder: false},
			DefaultWeight: nil,
		}},
		InviteURL: "https://chipin.example.test/join/invite-token",
	}, body))
}
