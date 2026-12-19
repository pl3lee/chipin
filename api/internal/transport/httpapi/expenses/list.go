package expenses

import (
	"fmt"
	"strings"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
)

var listLimits = domainexpense.ListLimits{Default: 50, Max: 200}

func parseListQuery(input *ListExpensesInput) (domainexpense.ListQuery, error) {
	groupID, err := queryUUID(input.GroupID, "group_id")
	if err != nil {
		return domainexpense.ListQuery{}, err
	}
	personID, err := queryUUID(input.PersonID, "person_id")
	if err != nil {
		return domainexpense.ListQuery{}, err
	}

	return domainexpense.ParseListQuery(domainexpense.ListFilter{
		GroupID:              groupID,
		PersonID:             personID,
		Search:               input.Q,
		Category:             input.Category,
		Kind:                 input.Kind,
		FromDate:             input.DateFrom,
		ToDate:               input.DateTo,
		Cursor:               input.Cursor,
		Limit:                input.Limit,
		IncludeDeleted:       input.IncludeDeleted,
		PrioritizeItemClaims: input.PrioritizeItemClaims,
	}, listLimits)
}

func queryUUID(raw, field string) (uuid.UUID, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return uuid.Nil, nil
	}
	id, err := uuid.Parse(trimmed)
	if err != nil {
		return uuid.Nil, fmt.Errorf("%s must be a uuid", field)
	}

	return id, nil
}
