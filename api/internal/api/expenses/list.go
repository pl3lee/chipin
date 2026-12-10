package expenses

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	sharedapi "github.com/pl3lee/chipin/api/internal/api/shared"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
)

const (
	defaultLimit = 50
	maxLimit     = 200
)

type cursorBody struct {
	Date              string `json:"date"`
	CreatedAt         string `json:"created_at"`
	ID                string `json:"id"`
	PendingItemClaims bool   `json:"pending_item_claims,omitempty"`
}

func parseListQuery(input *ListExpensesInput) (domainexpense.ListQuery, error) {
	query := domainexpense.ListQuery{
		IncludeDeleted:       input.IncludeDeleted,
		PrioritizeItemClaims: input.PrioritizeItemClaims,
		Limit:                defaultLimit,
	}
	if strings.TrimSpace(input.Limit) != "" {
		limit, err := strconv.Atoi(strings.TrimSpace(input.Limit))
		if err != nil || limit < 1 || limit > maxLimit {
			return domainexpense.ListQuery{}, fmt.Errorf("limit must be between 1 and %d", maxLimit)
		}
		query.Limit = limit
	}
	if strings.TrimSpace(input.GroupID) != "" {
		groupID, err := uuid.Parse(input.GroupID)
		if err != nil {
			return domainexpense.ListQuery{}, fmt.Errorf("group_id must be a uuid")
		}
		query.GroupID = groupID
	}
	if strings.TrimSpace(input.PersonID) != "" {
		personID, err := uuid.Parse(input.PersonID)
		if err != nil {
			return domainexpense.ListQuery{}, fmt.Errorf("person_id must be a uuid")
		}
		query.PersonID = personID
	}
	query.Search = strings.TrimSpace(input.Q)
	if strings.TrimSpace(input.Category) != "" {
		category := domaincategory.ID(strings.TrimSpace(input.Category))
		if !domaincategory.IsValid(category) {
			return domainexpense.ListQuery{}, fmt.Errorf("category is not a known category")
		}
		query.Category = category
	}
	if strings.TrimSpace(input.Kind) != "" {
		kind, err := domainexpense.ParseKind(input.Kind)
		if err != nil {
			return domainexpense.ListQuery{}, fmt.Errorf("kind must be expense, payment or conversion")
		}
		query.Kind = kind
	}
	if strings.TrimSpace(input.DateFrom) != "" {
		date, err := time.Parse(time.DateOnly, input.DateFrom)
		if err != nil {
			return domainexpense.ListQuery{}, fmt.Errorf("date_from must be a date in YYYY-MM-DD")
		}
		query.FromDate = date
	}
	if strings.TrimSpace(input.DateTo) != "" {
		date, err := time.Parse(time.DateOnly, input.DateTo)
		if err != nil {
			return domainexpense.ListQuery{}, fmt.Errorf("date_to must be a date in YYYY-MM-DD")
		}
		query.ToDate = date
	}
	if query.Cursor != nil && query.FromDate.After(query.ToDate) {
		return domainexpense.ListQuery{}, fmt.Errorf("date_from must be on or before date_to")
	}
	if strings.TrimSpace(input.Cursor) != "" {
		cursor, err := decodeCursor(input.Cursor)
		if err != nil {
			return domainexpense.ListQuery{}, fmt.Errorf("cursor is invalid")
		}
		query.Cursor = cursor
	}

	return query, nil
}

func encodeCursor(cursor domainexpense.Cursor) (string, error) {
	return sharedapi.EncodeCursor(cursorBody{
		Date:              cursor.Date.Format(time.DateOnly),
		CreatedAt:         cursor.CreatedAt.UTC().Format(time.RFC3339Nano),
		ID:                cursor.ID.String(),
		PendingItemClaims: cursor.PendingItemClaims,
	})
}

func decodeCursor(raw string) (*domainexpense.Cursor, error) {
	body, err := sharedapi.DecodeCursor[cursorBody](raw)
	if err != nil {
		return nil, err
	}
	date, err := time.Parse(time.DateOnly, body.Date)
	if err != nil {
		return nil, err
	}
	createdAt, err := time.Parse(time.RFC3339Nano, body.CreatedAt)
	if err != nil {
		return nil, err
	}
	id, err := uuid.Parse(body.ID)
	if err != nil {
		return nil, err
	}

	return &domainexpense.Cursor{Date: date, CreatedAt: createdAt, ID: id, PendingItemClaims: body.PendingItemClaims}, nil
}
