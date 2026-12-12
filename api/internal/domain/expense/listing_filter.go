package expense

import (
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
)

// ListLimits is an edge's page-size policy: the limit a request that names none
// gets, and the largest it may name.
type ListLimits struct {
	Default int
	Max     int
}

// ListFilter is what a list request names, as its edge received it: group and
// person already resolved, every other value raw. An empty value means the
// filter is not applied.
type ListFilter struct {
	GroupID              uuid.UUID
	PersonID             uuid.UUID
	Search               string
	Category             string
	Kind                 string
	FromDate             string
	ToDate               string
	Cursor               string
	Limit                string
	IncludeDeleted       bool
	PrioritizeItemClaims bool
}

// ParseListQuery turns a filter into the query a list service reads, applying
// the edge's page-size policy. The date range is checked only when both dates
// are set.
func ParseListQuery(filter ListFilter, limits ListLimits) (ListQuery, error) {
	limit, err := parseListLimit(filter.Limit, limits)
	if err != nil {
		return ListQuery{}, err
	}
	query := ListQuery{
		GroupID:              filter.GroupID,
		PersonID:             filter.PersonID,
		Search:               strings.TrimSpace(filter.Search),
		IncludeDeleted:       filter.IncludeDeleted,
		PrioritizeItemClaims: filter.PrioritizeItemClaims,
		Limit:                limit,
	}
	if raw := strings.TrimSpace(filter.Category); raw != "" {
		category := domaincategory.ID(raw)
		if !domaincategory.IsValid(category) {
			return ListQuery{}, ErrListCategory
		}
		query.Category = category
	}
	if raw := strings.TrimSpace(filter.Kind); raw != "" {
		kind, kindErr := ParseKind(raw)
		if kindErr != nil {
			return ListQuery{}, ErrListKind
		}
		query.Kind = kind
	}
	fromDate, err := parseListDate("date_from", filter.FromDate)
	if err != nil {
		return ListQuery{}, err
	}
	toDate, err := parseListDate("date_to", filter.ToDate)
	if err != nil {
		return ListQuery{}, err
	}
	if !fromDate.IsZero() && !toDate.IsZero() && fromDate.After(toDate) {
		return ListQuery{}, ErrListDateRange
	}
	query.FromDate = fromDate
	query.ToDate = toDate
	if raw := strings.TrimSpace(filter.Cursor); raw != "" {
		cursor, cursorErr := DecodeListCursor(raw)
		if cursorErr != nil {
			return ListQuery{}, cursorErr
		}
		query.Cursor = cursor
	}

	return query, nil
}

func parseListLimit(raw string, limits ListLimits) (int, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return limits.Default, nil
	}
	limit, err := strconv.Atoi(trimmed)
	if err != nil || limit < 1 || limit > limits.Max {
		return 0, &ListLimitError{Max: limits.Max}
	}

	return limit, nil
}

func parseListDate(field, raw string) (time.Time, error) {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return time.Time{}, nil
	}
	date, err := time.Parse(time.DateOnly, trimmed)
	if err != nil {
		return time.Time{}, &ListDateError{Field: field, Value: trimmed}
	}

	return date, nil
}
