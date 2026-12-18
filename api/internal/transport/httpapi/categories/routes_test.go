package categories_test

import (
	"net/http"
	"testing"

	"github.com/danielgtaylor/huma/v2"
	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	authservice "github.com/pl3lee/chipin/api/internal/service/auth"
	"github.com/pl3lee/chipin/api/internal/transport/httpapi/apitest"
	categoriesapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/categories"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestListCategories(t *testing.T) {
	t.Parallel()

	authService := sharedapi.NewAuthServiceMock(t)
	user := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-00000000d001"), Name: "Alex Rivera", HasIdentity: true}
	authService.EXPECT().Authenticate(mock.Anything, authservice.AuthenticateInput{SessionToken: "unit-token"}).Return(authservice.AuthenticateOutput{User: user}, nil)

	handler := apitest.NewHumaHandler(func(api huma.API) {
		categoriesapi.RegisterRoutes(api, authService)
	})

	var body categoriesapi.ListCategoriesResponseBody
	resp := apitest.DoJSON(t, handler, http.MethodGet, "/v1/categories", nil, &body, apitest.WithHeader("Authorization", "Bearer unit-token"))
	require.Equal(t, http.StatusOK, resp.StatusCode)

	expected := categoriesapi.ListCategoriesResponseBody{Categories: make([]categoriesapi.CategoryBody, 0)}
	for _, category := range domaincategory.All() {
		expected.Categories = append(expected.Categories, categoriesapi.CategoryBody{
			ID:           string(category.ID),
			Label:        category.Label,
			Section:      string(category.Section),
			SectionLabel: category.SectionLabel,
			Icon:         category.Icon,
		})
	}
	require.Len(t, body.Categories, 32)
	require.Empty(t, cmp.Diff(expected, body))
}
