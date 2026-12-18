package friends_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	friendsapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/friends"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

var (
	meID     = uuid.MustParse("0195df03-b401-7000-8000-00000000f001")
	friendID = uuid.MustParse("0195df03-b401-7000-8000-00000000f002")
)

func newHandler(t *testing.T, service friendsapi.Service, authService sharedapi.AuthService) http.Handler {
	t.Helper()

	return apitest.NewHumaHandler(func(api huma.API) {
		friendsapi.RegisterRoutes(api, service, authService)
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

func TestFriendsRoutes_List(t *testing.T) {
	t.Parallel()

	service := friendsapi.NewServiceMock(t)
	service.EXPECT().ListFriends(mock.Anything, peopleservice.ListFriendsInput{UserID: meID}).Return(peopleservice.ListFriendsOutput{
		Friends: []domainuser.User{
			{ID: friendID, Name: "Sam Chen", Email: "sam@example.com", HasIdentity: true},
			{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000f003"), Name: "Grandma"},
		},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body friendsapi.ListFriendsResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/friends", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(friendsapi.ListFriendsResponseBody{
		Friends: []persontransport.Person{
			{ID: friendID.String(), Name: "Sam Chen", Email: emailPtr("sam@example.com"), AvatarURL: "", IsPlaceholder: false},
			{ID: "0195df03-b401-7000-8000-00000000f003", Name: "Grandma", Email: nil, AvatarURL: "", IsPlaceholder: true},
		},
	}, body))
}

func TestFriendsRoutes_Add(t *testing.T) {
	t.Parallel()

	service := friendsapi.NewServiceMock(t)
	service.EXPECT().AddFriend(mock.Anything, peopleservice.AddFriendInput{
		UserID: meID, Name: "Grandma", Email: stringPtr("grandma@example.com"),
	}).Return(peopleservice.AddFriendOutput{
		Person: domainuser.User{ID: friendID, Name: "Grandma", Email: "grandma@example.com", CreatedByUserID: meID},
	}, nil)

	handler := newHandler(t, service, newAuth(t))

	var body persontransport.Person
	resp := apitest.DoJSON(t, handler, http.MethodPost, "/v1/friends", map[string]any{
		"name": "Grandma", "email": "grandma@example.com",
	}, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)
	require.Empty(t, cmp.Diff(persontransport.Person{
		ID: friendID.String(), Name: "Grandma", Email: emailPtr("grandma@example.com"), AvatarURL: "", IsPlaceholder: true,
	}, body))
}

func TestFriendsRoutes_Remove(t *testing.T) {
	t.Parallel()

	t.Run("removes a settled friend", func(t *testing.T) {
		t.Parallel()

		service := friendsapi.NewServiceMock(t)
		service.EXPECT().RemoveFriend(mock.Anything, peopleservice.RemoveFriendInput{UserID: meID, PersonID: friendID}).Return(nil)

		handler := newHandler(t, service, newAuth(t))

		resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/friends/"+friendID.String(), nil, nil, apitest.WithHeader("Authorization", "Bearer unit-token"))
		require.Equal(t, http.StatusOK, resp.StatusCode)
	})

	t.Run("unsettled balance names the friend and amount", func(t *testing.T) {
		t.Parallel()

		service := friendsapi.NewServiceMock(t)
		service.EXPECT().RemoveFriend(mock.Anything, mock.Anything).Return(&peopleservice.BalanceNotSettledError{
			Detail: "Sam Chen still has a balance with you (owes you USD 3.33). Settle up before removing them.",
		})

		handler := newHandler(t, service, newAuth(t))

		var body sharedapi.ErrorModel
		resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/friends/"+friendID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
		require.Equal(t, http.StatusConflict, resp.StatusCode)
		require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
			Status: http.StatusConflict,
			Title:  "Conflict",
			Detail: "Sam Chen still has a balance with you (owes you USD 3.33). Settle up before removing them.",
			Key:    sharedapi.ErrorKeyBalanceNotSettled,
		}, body))
	})

	t.Run("unsettled balance without detail keeps the default wording", func(t *testing.T) {
		t.Parallel()

		service := friendsapi.NewServiceMock(t)
		service.EXPECT().RemoveFriend(mock.Anything, mock.Anything).Return(domainperson.ErrBalanceNotSettled)

		handler := newHandler(t, service, newAuth(t))

		var body sharedapi.ErrorModel
		resp := apitest.DoJSON(t, handler, http.MethodDelete, "/v1/friends/"+friendID.String(), nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
		require.Equal(t, http.StatusConflict, resp.StatusCode)
		require.Empty(t, cmp.Diff(sharedapi.ErrorModel{
			Status: http.StatusConflict,
			Title:  "Conflict",
			Detail: "Your balance with this person must be zero in every currency.",
			Key:    sharedapi.ErrorKeyBalanceNotSettled,
		}, body))
	})
}

func emailPtr(value string) *string {
	return &value
}

func stringPtr(value string) *string {
	return &value
}
