package mcp

import (
	"context"
	"fmt"
	"strconv"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	activityservice "github.com/pl3lee/chipin/api/internal/service/activity"
)

type ListActivityResult struct {
	Activities []ActivityView `json:"activities"`
	NextCursor *string        `json:"next_cursor"`
}

type listActivityArgs struct {
	Group  string `json:"group,omitempty" jsonschema:"Only activities of this group, by id or exact name."`
	Limit  int    `json:"limit,omitempty" jsonschema:"How many activities to return, 1 to 100. Defaults to 25."`
	Cursor string `json:"cursor,omitempty" jsonschema:"The next_cursor of a previous list_activity result, to read the following page."`
}

func (t *toolset) listActivity(ctx context.Context, c *call, in listActivityArgs) (*sdk.CallToolResult, ListActivityResult, error) {
	limit, err := listLimit(in.Limit)
	if err != nil {
		return nil, ListActivityResult{}, err
	}
	query := activityservice.ListInput{UserID: c.actor.ID, Limit: limit}
	if trimmed := strings.TrimSpace(in.Group); trimmed != "" {
		group, groupErr := c.resolver.group(ctx, trimmed)
		if groupErr != nil {
			return nil, ListActivityResult{}, groupErr
		}
		query.GroupID = group.ID
	}
	if trimmed := strings.TrimSpace(in.Cursor); trimmed != "" {
		cursor, cursorErr := decodeActivityCursor(trimmed)
		if cursorErr != nil {
			return nil, ListActivityResult{}, cursorErr
		}
		query.Cursor = cursor
	}
	page, err := t.services.Activity.List(ctx, query)
	if err != nil {
		return nil, ListActivityResult{}, err
	}
	result := ListActivityResult{Activities: make([]ActivityView, 0, len(page.Page.Items))}
	for _, item := range page.Page.Items {
		result.Activities = append(result.Activities, newActivityView(item))
	}
	if page.Page.NextCursor != nil {
		encoded, encodeErr := encodeActivityCursor(*page.Page.NextCursor)
		if encodeErr != nil {
			return nil, ListActivityResult{}, encodeErr
		}
		result.NextCursor = &encoded
	}
	if len(result.Activities) == 0 {
		return sentence("No activity yet."), result, nil
	}
	phrases := make([]string, 0, min(3, len(result.Activities)))
	for _, item := range result.Activities[:min(3, len(result.Activities))] {
		phrases = append(phrases, activityPhrase(item))
	}
	total := strconv.Itoa(len(result.Activities))
	if result.NextCursor != nil {
		total += "+"
	}

	return sentence(fmt.Sprintf("%s %s: %s.", total, plural(len(result.Activities), "activity", "activities"), strings.Join(phrases, "; "))), result, nil
}

func activityPhrase(item ActivityView) string {
	actor := "someone"
	if item.Actor != nil {
		actor = item.Actor.Name
	}
	parts := []string{item.Kind, "by " + actor}
	line := item.Payload.ItemName
	if line != "" {
		parts = append(parts, "\""+line+"\"")
	} else if item.Payload.ExpenseDescription != "" {
		parts = append(parts, "\""+item.Payload.ExpenseDescription+"\"")
	}
	if item.Payload.Total != "" && item.Payload.Currency != "" {
		parts = append(parts, item.Payload.Total+" "+item.Payload.Currency)
	}
	if subject := item.Payload.SubjectPerson; line != "" && subject != nil && (item.Actor == nil || subject.ID != item.Actor.ID) {
		parts = append(parts, "for "+subject.Name)
	}
	if item.GroupName != "" {
		parts = append(parts, "in "+item.GroupName)
	}
	if item.Payload.CommentBody != "" {
		parts = append(parts, "\""+item.Payload.CommentBody+"\"")
	}

	return strings.Join(parts, " ")
}
