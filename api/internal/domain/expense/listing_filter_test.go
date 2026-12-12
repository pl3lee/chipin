package expense_test

import (
	"strconv"
	"testing"
	"time"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	"github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/stretchr/testify/require"
)

func TestParseListQuery(t *testing.T) {
	t.Parallel()

	groupID := uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000002")
	personID := uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000003")
	position := expense.Cursor{
		Date:      time.Date(2026, time.November, 20, 0, 0, 0, 0, time.UTC),
		CreatedAt: time.Date(2026, time.November, 20, 10, 0, 0, 0, time.UTC),
		ID:        uuid.MustParse("019d37b7-0001-7aaa-8aaa-000000000004"),
	}
	encoded, err := expense.EncodeListCursor(position)
	require.NoError(t, err)

	query, err := expense.ParseListQuery(expense.ListFilter{
		GroupID:              groupID,
		PersonID:             personID,
		Search:               "  dinner ",
		Category:             "dining",
		Kind:                 "payment",
		FromDate:             "2026-11-01",
		ToDate:               "2026-11-30",
		Cursor:               encoded,
		Limit:                "10",
		IncludeDeleted:       true,
		PrioritizeItemClaims: true,
	}, expense.ListLimits{Default: 25, Max: 100})
	require.NoError(t, err)
	require.Equal(t, domaincategory.Dining, query.Category)
	require.Equal(t, expense.KindPayment, query.Kind)
	require.Equal(t, "dinner", query.Search)
	require.Equal(t, 10, query.Limit)
	require.Equal(t, groupID, query.GroupID)
	require.Equal(t, personID, query.PersonID)
	require.True(t, query.IncludeDeleted)
	require.True(t, query.PrioritizeItemClaims)
	require.Equal(t, time.Date(2026, time.November, 1, 0, 0, 0, 0, time.UTC), query.FromDate)
	require.Equal(t, time.Date(2026, time.November, 30, 0, 0, 0, 0, time.UTC), query.ToDate)
	require.NotNil(t, query.Cursor)
	require.Equal(t, position, *query.Cursor)
}

func TestParseListQueryAppliesThePageSizePolicy(t *testing.T) {
	t.Parallel()

	limits := expense.ListLimits{Default: 25, Max: 100}

	unset, err := expense.ParseListQuery(expense.ListFilter{}, limits)
	require.NoError(t, err)
	require.Equal(t, 25, unset.Limit)

	named, err := expense.ParseListQuery(expense.ListFilter{Limit: strconv.Itoa(100)}, limits)
	require.NoError(t, err)
	require.Equal(t, 100, named.Limit)
}

func TestParseListQueryRejectsUnknownValues(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		filter expense.ListFilter
		want   string
	}{
		{name: "limit is not a number", filter: expense.ListFilter{Limit: "ten"}, want: "limit must be between 1 and 100"},
		{name: "limit below one", filter: expense.ListFilter{Limit: "0"}, want: "limit must be between 1 and 100"},
		{name: "limit above the maximum", filter: expense.ListFilter{Limit: "101"}, want: "limit must be between 1 and 100"},
		{name: "category is not known", filter: expense.ListFilter{Category: "pizza"}, want: "category is not a known category"},
		{name: "kind is not known", filter: expense.ListFilter{Kind: "refund"}, want: "kind must be expense, payment or conversion"},
		{name: "date from is not a date", filter: expense.ListFilter{FromDate: "20-11-2026"}, want: "date_from must be a date in YYYY-MM-DD"},
		{name: "date to is not a date", filter: expense.ListFilter{ToDate: "2026-11-31"}, want: "date_to must be a date in YYYY-MM-DD"},
		{name: "date from is after date to", filter: expense.ListFilter{FromDate: "2026-12-01", ToDate: "2026-11-01"}, want: "date_from must be on or before date_to"},
		{name: "cursor is not a cursor", filter: expense.ListFilter{Cursor: "not-a-cursor"}, want: "cursor is invalid"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			_, err := expense.ParseListQuery(tt.filter, expense.ListLimits{Default: 25, Max: 100})
			require.EqualError(t, err, tt.want)
		})
	}
}

func TestParseListQueryChecksTheDateRangeOnlyWhenBothDatesAreSet(t *testing.T) {
	t.Parallel()

	limits := expense.ListLimits{Default: 25, Max: 100}

	fromOnly, err := expense.ParseListQuery(expense.ListFilter{FromDate: "2026-12-01"}, limits)
	require.NoError(t, err)
	require.Equal(t, time.Date(2026, time.December, 1, 0, 0, 0, 0, time.UTC), fromOnly.FromDate)

	toOnly, err := expense.ParseListQuery(expense.ListFilter{ToDate: "2020-01-01"}, limits)
	require.NoError(t, err)
	require.Equal(t, time.Date(2020, time.January, 1, 0, 0, 0, 0, time.UTC), toOnly.ToDate)
}

func TestParseListQueryNamesTheDateFilterItRejected(t *testing.T) {
	t.Parallel()

	_, err := expense.ParseListQuery(expense.ListFilter{ToDate: "2026-11-31"}, expense.ListLimits{Default: 25, Max: 100})
	var dateErr *expense.ListDateError
	require.ErrorAs(t, err, &dateErr)
	require.Equal(t, "date_to", dateErr.Field)
	require.Equal(t, "2026-11-31", dateErr.Value)
}
