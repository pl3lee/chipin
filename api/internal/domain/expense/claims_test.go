package expense_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
	"github.com/stretchr/testify/require"
)

func TestApplyItemClaim(t *testing.T) {
	t.Parallel()

	itemID := uuid.MustParse("0195df03-b401-7000-8000-000000008204")
	alex := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008001")}
	sam := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008002")}
	claimable := func() domainexpense.Expense {
		return domainexpense.Expense{
			ID:          uuid.MustParse("0195df03-b401-7000-8000-000000008200"),
			Kind:        domainexpense.KindExpense,
			GroupID:     uuid.MustParse("0195df03-b401-7000-8000-000000008004"),
			SplitMethod: domainsplit.MethodItemized,
			Repeat:      domainexpense.RepeatNone,
			Items: []domainexpense.Item{
				{ID: itemID, Name: "Wine", AmountMinor: 1200, People: []domainuser.User{alex}},
				{ID: uuid.MustParse("0195df03-b401-7000-8000-000000008205"), Name: "Pasta", AmountMinor: 2400, People: []domainuser.User{alex, sam}},
			},
		}
	}

	tests := []struct {
		name       string
		change     func(*domainexpense.Expense)
		itemID     uuid.UUID
		person     uuid.UUID
		claim      bool
		wantChange bool
		wantErr    error
	}{
		{
			name:       "a person claims a line nobody has",
			itemID:     itemID,
			person:     sam.ID,
			claim:      true,
			wantChange: true,
		},
		{
			name:   "a person claims a line they already have",
			itemID: itemID,
			person: alex.ID,
			claim:  true,
		},
		{
			name:       "a person unclaims a line someone else still has",
			itemID:     uuid.MustParse("0195df03-b401-7000-8000-000000008205"),
			person:     sam.ID,
			claim:      false,
			wantChange: true,
		},
		{
			name:   "a person unclaims a line they are not on",
			itemID: itemID,
			person: sam.ID,
			claim:  false,
		},
		{
			name:    "the last person unclaims a line that repeats",
			change:  func(e *domainexpense.Expense) { e.Repeat = domainexpense.RepeatMonthly },
			itemID:  itemID,
			person:  alex.ID,
			claim:   false,
			wantErr: domainexpense.ErrUnclaimedRepeat,
		},
		{
			name:       "the last person unclaims a line that does not repeat",
			itemID:     itemID,
			person:     alex.ID,
			claim:      false,
			wantChange: true,
		},
		{
			name:    "a deleted expense takes no claim",
			change:  func(e *domainexpense.Expense) { e.DeletedAt = time.Now() },
			itemID:  itemID,
			person:  sam.ID,
			claim:   true,
			wantErr: domainexpense.ErrExpenseDeleted,
		},
		{
			name:    "a line that is not on the expense",
			itemID:  uuid.MustParse("0195df03-b401-7000-8000-0000000082ff"),
			person:  sam.ID,
			claim:   true,
			wantErr: domainexpense.ErrExpenseItemNotFound,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			expense := claimable()
			if test.change != nil {
				test.change(&expense)
			}

			changed, err := expense.ApplyItemClaim(test.itemID, test.person, test.claim)
			require.ErrorIs(t, err, test.wantErr)
			require.Equal(t, test.wantChange, changed)
		})
	}
}
