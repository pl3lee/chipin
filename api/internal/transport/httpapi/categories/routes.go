package categories

import (
	"context"

	"github.com/danielgtaylor/huma/v2"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	sharedapi "github.com/pl3lee/chipin/api/internal/transport/httpapi/shared"
)

type Handler struct {
	authService sharedapi.AuthService
}

type CategoryBody struct {
	ID           string `json:"id"`
	Label        string `json:"label"`
	Section      string `json:"section"`
	SectionLabel string `json:"section_label"`
	Icon         string `json:"icon"`
}

type ListCategoriesResponseBody struct {
	Categories []CategoryBody `json:"categories"`
}

type ListCategoriesInput struct {
	Authorization string `header:"Authorization"`
}

type ListCategoriesOutput struct {
	Body ListCategoriesResponseBody
}

func RegisterRoutes(api huma.API, authService sharedapi.AuthService) {
	h := Handler{authService: authService}
	huma.Get(api, "/v1/categories", h.listCategories, sharedapi.WithOpenAPIExample(sharedapi.OpenAPIExample{
		Response: map[string]any{"categories": []any{
			map[string]any{"id": "dining", "label": "Dining", "section": "food", "section_label": "Food & drink", "icon": "utensils"},
			map[string]any{"id": "groceries", "label": "Groceries", "section": "food", "section_label": "Food & drink", "icon": "shopping-basket"},
		}},
	}))
}

func (h Handler) listCategories(ctx context.Context, input *ListCategoriesInput) (*ListCategoriesOutput, error) {
	if _, err := sharedapi.AuthenticateMixed(ctx, h.authService, input.Authorization); err != nil {
		return nil, err
	}
	all := domaincategory.All()
	body := ListCategoriesResponseBody{Categories: make([]CategoryBody, 0, len(all))}
	for _, category := range all {
		body.Categories = append(body.Categories, CategoryBody{
			ID:           string(category.ID),
			Label:        category.Label,
			Section:      string(category.Section),
			SectionLabel: category.SectionLabel,
			Icon:         category.Icon,
		})
	}

	return &ListCategoriesOutput{Body: body}, nil
}
