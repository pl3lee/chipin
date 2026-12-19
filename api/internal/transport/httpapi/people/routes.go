package people

import (
	"context"
	"errors"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/uuid"
	domainperson "github.com/pl3lee/chipin/api/internal/domain/person"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	peopleservice "github.com/pl3lee/chipin/api/internal/service/people"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Service interface {
	Search(ctx context.Context, input peopleservice.SearchPeopleInput) (peopleservice.SearchPeopleOutput, error)
	UpdatePerson(ctx context.Context, input peopleservice.UpdatePersonInput) (peopleservice.UpdatePersonOutput, error)
}

type Handler struct {
	service     Service
	authService sharedapi.AuthService
}

type ListPeopleResponseBody struct {
	People []persontransport.Person `json:"people"`
}

type ListPeopleInput struct {
	Authorization string `header:"Authorization"`
	Query         string `query:"q"`
}

type ListPeopleOutput struct {
	Body ListPeopleResponseBody
}

type UpdatePersonRequestBody struct {
	Name  *string `json:"name,omitempty"`
	Email *string `json:"email,omitempty"`
}

type UpdatePersonInput struct {
	Authorization string `header:"Authorization"`
	PersonID      string `path:"personId" apicheck:"required,uuid_not_nil"`
	Body          UpdatePersonRequestBody
}

type UpdatePersonOutput struct {
	Body persontransport.Person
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
	huma.Get(api, "/v1/people", h.listPeople, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"people": []any{person}},
	}))
	huma.Patch(api, "/v1/people/{personId}", h.updatePerson, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Parameters: map[string]any{"personId": sharedapi.ExampleUserID},
		Request:    map[string]any{"name": "Grandma Chen", "email": "grandma@example.com"},
		Response:   map[string]any{"id": sharedapi.ExampleUserID, "name": "Grandma Chen", "email": "grandma@example.com", "avatar_url": "", "is_placeholder": true},
	}))
}

func (h Handler) listPeople(ctx context.Context, input *ListPeopleInput) (*ListPeopleOutput, error) {
	authenticated, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization)
	if err != nil {
		return nil, err
	}

	result, listErr := h.service.Search(ctx, peopleservice.SearchPeopleInput{
		UserID: authenticated.User.ID,
		Query:  input.Query,
	})
	if listErr != nil {
		return nil, mapError(ctx, listErr)
	}

	people := make([]persontransport.Person, 0, len(result.People))
	for _, person := range result.People {
		people = append(people, persontransport.New(person))
	}

	return &ListPeopleOutput{Body: ListPeopleResponseBody{People: people}}, nil
}

func (h Handler) updatePerson(ctx context.Context, input *UpdatePersonInput) (*UpdatePersonOutput, error) {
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

	result, updateErr := h.service.UpdatePerson(ctx, peopleservice.UpdatePersonInput{
		UserID:   authenticated.User.ID,
		PersonID: personID,
		Name:     input.Body.Name,
		Email:    input.Body.Email,
	})
	if updateErr != nil {
		return nil, mapError(ctx, updateErr)
	}

	return &UpdatePersonOutput{Body: persontransport.New(result.Person)}, nil
}

func mapError(ctx context.Context, err error) error {
	switch {
	case errors.Is(err, domainperson.ErrInvalidName):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidName, "name must be between 1 and 80 characters")
	case errors.Is(err, domainperson.ErrInvalidEmail):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidEmail, "email must be a valid email address")
	case errors.Is(err, domainperson.ErrPlaceholderOnly):
		return sharedapi.UnprocessableEntity(sharedapi.ErrorKeyInvalidRequest, "only placeholders can be edited")
	case errors.Is(err, domainperson.ErrEmailInUse):
		return sharedapi.Conflict(sharedapi.ErrorKeyInvalidEmail, "email already belongs to another person")
	case errors.Is(err, domainuser.ErrUserNotFound):
		return sharedapi.NotFound(sharedapi.ErrorKeyNotFound, "person not found")
	default:
		return sharedapi.InternalError(ctx, err)
	}
}
