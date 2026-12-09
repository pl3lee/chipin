package mcp

import (
	"context"
	"fmt"

	"github.com/google/uuid"
	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	expenseservice "github.com/pl3lee/chipin/api/internal/service/expense"
)

type draftItemArg struct {
	Name   string `json:"name"`
	Amount string `json:"amount" jsonschema:"The line total as a decimal string in the receipt currency."`
	Shared bool   `json:"shared,omitempty" jsonschema:"Preselect everyone for this item. Each person can opt out. Set only when the person asked to split this item among everyone."`
}

type createItemizedDraftArgs struct {
	Group        string         `json:"group" jsonschema:"The group id or exact name."`
	Description  string         `json:"description"`
	Currency     string         `json:"currency" jsonschema:"The verified receipt currency, as an ISO 4217 code."`
	Amount       string         `json:"amount" jsonschema:"The printed receipt total as a decimal string."`
	Date         string         `json:"date,omitempty" jsonschema:"The date as YYYY-MM-DD. Defaults to today."`
	Notes        string         `json:"notes,omitempty"`
	Participants []string       `json:"participants,omitempty" jsonschema:"Included people by id, name, email or me. Defaults to current group members."`
	Payers       []PayerArg     `json:"payers,omitempty"`
	Items        []draftItemArg `json:"items"`
	Extras       string         `json:"extras,omitempty" jsonschema:"Tax, tip and fees as one decimal amount, in addition to the sum of the items."`
}

type itemizedDraftResult struct {
	DraftID string `json:"draft_id"`
	GroupID string `json:"group_id"`
	URL     string `json:"url"`
}

func (t *toolset) createItemizedDraft(ctx context.Context, c *call, in createItemizedDraftArgs) (*sdk.CallToolResult, itemizedDraftResult, error) {
	var empty itemizedDraftResult
	if in.Currency == "" {
		return nil, empty, fmt.Errorf("verify the receipt currency and provide its ISO 4217 code")
	}
	group, currency, err := t.expenseScope(ctx, c, in.Group, in.Currency)
	if err != nil {
		return nil, empty, err
	}
	if group.ID == uuid.Nil {
		return nil, empty, domainexpense.ErrDraftGroupRequired
	}
	total, err := parseAmount(in.Amount, currency)
	if err != nil {
		return nil, empty, err
	}
	date, err := parseDate(in.Date)
	if err != nil {
		return nil, empty, err
	}
	extras, err := parseOptionalAmount(in.Extras, currency)
	if err != nil {
		return nil, empty, err
	}
	payers, err := c.resolvePayers(ctx, in.Payers, currency, total)
	if err != nil {
		return nil, empty, err
	}
	details := domainexpense.ItemizedDraftInput{
		GroupID: group.ID, Description: in.Description, Currency: currency, Date: date,
		TotalMinor: total, ExtrasMinor: extras, Notes: in.Notes, Payers: payers,
	}
	for _, ref := range in.Participants {
		person, err := c.resolver.person(ctx, ref)
		if err != nil {
			return nil, empty, err
		}
		details.ParticipantIDs = append(details.ParticipantIDs, person.ID)
	}
	for _, item := range in.Items {
		amount, err := parseAmount(item.Amount, currency)
		if err != nil {
			return nil, empty, fmt.Errorf("item %q: %w", item.Name, err)
		}
		details.Items = append(details.Items, domainexpense.DraftItem{
			Shared: item.Shared, ItemInput: domainexpense.ItemInput{Name: item.Name, AmountMinor: amount},
		})
	}
	record, err := t.services.Drafts.Create(ctx, expenseservice.DraftWriteInput{Actor: c.actor, ViaAgent: true, Details: details})
	if err != nil {
		return nil, empty, err
	}
	result := itemizedDraftResult{DraftID: record.ID.String(), GroupID: group.ID.String()}
	result.URL = fmt.Sprintf("%s/app/groups/%s?itemized-draft=%s", t.services.PublicOrigin, result.GroupID, result.DraftID)
	return sentence(fmt.Sprintf("Created %q in %s. Participants can now claim their items.", record.Draft.Description, group.Name)), result, nil
}
