package csvexchange

import (
	"fmt"
	"strings"
	"testing"

	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	"github.com/stretchr/testify/mock"
	"github.com/stretchr/testify/require"
)

func TestImportMapsChipInAndSplitwiseCategories(t *testing.T) {
	t.Parallel()

	service, expenses, groups := newTestService(t)
	expectGroup(t, groups, me(), lisbonGroup())
	next := byte(1)
	service.newID = func() (uuid.UUID, error) {
		id := uuid.MustParse(fmt.Sprintf("0195df03-b401-7000-8000-00000000c2%02x", next))
		next++

		return id, nil
	}

	cases := []struct {
		label string
		want  domaincategory.ID
	}{
		{label: "Flights", want: domaincategory.Flights},
		{label: "Dining out", want: domaincategory.Dining},
		{label: "Hotel", want: domaincategory.Lodging},
		{label: "Vacation", want: domaincategory.General},
	}
	file := "Date,Description,Category,Cost,Currency,Alex Chen,Dev User\n"
	for index, testCase := range cases {
		file += fmt.Sprintf("2026-09-%02d,Row %d,%s,10.00,EUR,5.00,-5.00\n", index+2, index, testCase.label)
	}

	var created []domainexpense.Expense
	expenses.EXPECT().ImportExpenses(mock.Anything, mock.MatchedBy(func(inputs []domainexpense.Expense) bool {
		created = inputs

		return true
	}), mock.Anything, mock.Anything).Return(nil)

	_, err := service.Import(testCtx, ImportInput{
		Actor:   me(),
		GroupID: groupID,
		File:    strings.NewReader(file),
		Mapping: []ColumnMapping{{Column: "Alex Chen", PersonID: alexID}, {Column: "Dev User", PersonID: meID}},
	})
	require.NoError(t, err)
	require.Len(t, created, len(cases))
	for index, testCase := range cases {
		if created[index].Category != testCase.want {
			t.Errorf("row with category %q imported as %q, want %q", testCase.label, created[index].Category, testCase.want)
		}
	}
}
