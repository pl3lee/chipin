package friends

import (
	"context"
	"errors"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainblock "github.com/pl3lee/chipin/api/internal/domain/block"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	ListFriends(ctx context.Context, input peopleservice.ListFriendsInput) (peopleservice.ListFriendsOutput, error)
	AddFriend(ctx context.Context, input peopleservice.AddFriendInput) (peopleservice.AddFriendOutput, error)
	RemoveFriend(ctx context.Context, input peopleservice.RemoveFriendInput) error
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type ListFriendsResponseBody struct {
	Friends []persontransport.Person `json:"friends"`
}

type ListFriendsInput struct {
	Authorization string `header:"Authorization"`
}

type ListFriendsOutput struct {
	Body ListFriendsResponseBody
}

type AddFriendRequestBody struct {
	Name  string  `json:"name" apicheck:"required"`
	Email *string `json:"email,omitempty"`
}

type AddFriendInput struct {
	Authorization string `header:"Authorization"`
	Body          AddFriendRequestBody
}

type AddFriendOutput struct {
	Body persontransport.Person
}

type RemoveFriendInput struct {
	Authorization string `header:"Authorization"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
}

type RemoveFriendOutput struct {
	Body struct{}
}

func RegisterRoutes(api huma.API, service Service, authService sharedapi.AuthService) {
	h := Handler{service: service, authService: authService}
	person := map[string]any{
		"id":             sharedapi.ExampleUserID,
		"name":           "Sam Chen",
		"email":          "sam@example.com",
		"avatar_url":     "",
		"is_placeholder": false,
	}
	huma.Get(api, "/v1/friends", h.listFriends, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"friends": []any{person}},
	}))
	huma.Post(api, "/v1/friends", h.addFriend, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Request:  map[string]any{"name": "Sam Chen", "email": "sam@example.com"},
		Response: person,
	}))
	huma.Delete(api, "/v1/friends/{personId}", h.removeFriend, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"personId": sharedapi.ExampleUserID},
		Response:   map[string]any{},
	}))
}

func (h Handler) listFriends(ctx context.Context, input *ListFriendsInput) (*ListFriendsOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	result, listErr := h.service.ListFriends(ctx, peopleservice.ListFriendsInput{UserID: authenticated.User.ID})
	if listErr != nil {
		return nil, mapError(ctx, listErr)
	}

	friends := make([]persontransport.Person, 0, len(result.Friends))
	for _, friend := range result.Friends {
		friends = append(friends, persontransport.New(friend))
	}

	return &ListFriendsOutput{Body: ListFriendsResponseBody{Friends: friends}}, nil
}

func (h Handler) addFriend(ctx context.Context, input *AddFriendInput) (*AddFriendOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	result, addErr := h.service.AddFriend(ctx, peopleservice.AddFriendInput{
		UserID: authenticated.User.ID,
		Name:   input.Body.Name,
		Email:  input.Body.Email,
	})
	if addErr != nil {
		return nil, mapError(ctx, addErr)
	}

	return &AddFriendOutput{Body: persontransport.New(result.Person)}, nil
}

func (h Handler) removeFriend(ctx context.Context, input *RemoveFriendInput) (*RemoveFriendOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}
	if err := sharedapi.ValidateStruct(input); err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, err.Error())
	}

	personID, err := uuid.Parse(input.PersonID)
	if err != nil {
		return nil, sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "person id must be a UUID")
	}

	if removeErr := h.service.RemoveFriend(ctx, peopleservice.RemoveFriendInput{
		UserID:   authenticated.User.ID,
		PersonID: personID,
	}); removeErr != nil {
		return nil, mapError(ctx, removeErr)
	}

	return &RemoveFriendOutput{}, nil
}

func mapError(ctx context.Context, err error) error {
	var balanceErr *peopleservice.BalanceNotSettledError

	switch {
	case errors.Is(err, domainblock.ErrPersonBlocked):
		return sharedapi.Conflict(sharedapi.ErrorKeyPersonBlocked, "You can't add this person.")
	case errors.As(err, &balanceErr):
		return sharedapi.Conflict(sharedapi.ErrorKeyBalanceNotSettled, balanceErr.Detail)
	case errors.Is(err, domainperson.ErrBalanceNotSettled):
		return sharedapi.Conflict(sharedapi.ErrorKeyBalanceNotSettled, "Your balance with this person must be zero in every currency.")
	case errors.Is(err, domainperson.ErrCannotFriendSelf):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "you cannot add or remove yourself as a friend")
	case errors.Is(err, domainperson.ErrInvalidName):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidName, "name must be between 1 and 80 characters")
	case errors.Is(err, domainperson.ErrInvalidEmail):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidEmail, "email must be a valid email address")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	case errors.Is(err, domainuser.ErrUserAlreadyExists):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidEmail, "email already belongs to another person")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
