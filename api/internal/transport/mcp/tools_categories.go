package mcp

import (
	"context"
	"fmt"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
)

type ListCategoriesResult struct {
	Categories []CategoryView `json:"categories"`
}

type listCategoriesArgs struct{}

func (t *toolset) listCategories(_ context.Context, _ *call, _ listCategoriesArgs) (*sdk.CallToolResult, ListCategoriesResult, error) {
	all := domaincategory.All()
	result := ListCategoriesResult{Categories: newCategoriesView(all)}
	if len(result.Categories) == 0 {
		return sentence("No categories are configured."), result, nil
	}
	labels := make([]string, 0, len(all))
	for _, entry := range all {
		labels = append(labels, entry.Label+" ("+string(entry.ID)+", "+string(entry.Section)+")")
	}

	return sentence(fmt.Sprintf("%d categories: %s.", len(labels), strings.Join(labels, ", "))), result, nil
}
