package mcp

import (
	"context"
	"fmt"
	"strings"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	conversionservice "github.com/pl3lee/chipin/api/internal/service/conversion"
)

type ConvertBalancesResult struct {
	Conversion ConversionView `json:"conversion"`
}

type convertBalancesArgs struct {
	Group    string `json:"group,omitempty" jsonschema:"The group to convert, by id or exact name. Omit when converting one friendship."`
	Person   string `json:"person,omitempty" jsonschema:"The friend to convert with, by id, exact name, or email. Omit when converting a group."`
	Currency string `json:"currency" jsonschema:"The ISO 4217 code every balance in scope moves into, for example CAD."`
}

func (t *toolset) convertBalances(ctx context.Context, c *call, in convertBalancesArgs) (*sdk.CallToolResult, ConvertBalancesResult, error) {
	target, err := money.ParseCurrency(in.Currency)
	if err != nil {
		return nil, ConvertBalancesResult{}, badArgErrorf("currency must be a three-letter ISO 4217 code such as CAD")
	}
	input := conversionservice.Input{Actor: c.actor, ViaAgent: true, Currency: target}
	groupRef := strings.TrimSpace(in.Group)
	personRef := strings.TrimSpace(in.Person)
	switch {
	case groupRef != "" && personRef != "":
		return nil, ConvertBalancesResult{}, badArgErrorf("pass a group or a person, not both: a conversion covers one group or one friendship")
	case groupRef != "":
		group, groupErr := c.resolver.group(ctx, groupRef)
		if groupErr != nil {
			return nil, ConvertBalancesResult{}, groupErr
		}
		input.GroupID = group.ID
	case personRef != "":
		person, personErr := c.resolver.person(ctx, personRef)
		if personErr != nil {
			return nil, ConvertBalancesResult{}, personErr
		}
		input.PersonID = person.ID
	default:
		return nil, ConvertBalancesResult{}, badArgErrorf("pass a group or a person: a conversion covers one group or one friendship")
	}
	conversion, err := t.services.Conversions.Create(ctx, input)
	if err != nil {
		return nil, ConvertBalancesResult{}, err
	}
	view := newConversionView(conversion)
	result := ConvertBalancesResult{Conversion: view}
	positions := make([]string, 0, len(view.Legs))
	for _, leg := range view.Legs {
		positions = append(positions, fmt.Sprintf("%s %s %s", leg.Person.Name, leg.To.Amount, leg.To.Currency))
	}

	return sentence(fmt.Sprintf("Converted to %s at rates from %s: %s.", view.Currency, view.RatesDate, strings.Join(positions, ", "))), result, nil
}
