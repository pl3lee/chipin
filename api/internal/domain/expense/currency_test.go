package expense_test

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

func TestExpenseRestatedIn(t *testing.T) {
	t.Parallel()

	aliceID := uuid.MustParse("0195df03-b401-7000-8000-0000000a0001")
	bobID := uuid.MustParse("0195df03-b401-7000-8000-0000000a0002")
	alice := domainuser.User{ID: aliceID}
	bob := domainuser.User{ID: bobID}
	itemID := uuid.MustParse("0195df03-b401-7000-8000-0000000c0002")

	tests := []struct {
		name       string
		expense    domainexpense.Expense
		target     domainmoney.Currency
		want       domainexpense.RestatedMoney
		wantErr    string
		wantFields []domainexpense.RestateField
	}{
		{
			name: "JPY to USD keeps written amounts with two payers",
			expense: domainexpense.Expense{
				Currency:    "JPY",
				TotalMinor:  1000,
				SplitMethod: domainsplit.MethodEqual,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 600}, {Person: bob, PaidMinor: 400}},
				Shares: []domainexpense.Share{
					{Person: alice, OwedMinor: 500},
					{Person: bob, OwedMinor: 500},
				},
			},
			target: "USD",
			want: domainexpense.RestatedMoney{
				Currency:   "USD",
				TotalMinor: 100000,
				Payers:     []domainexpense.Payer{{Person: alice, PaidMinor: 60000}, {Person: bob, PaidMinor: 40000}},
				Participants: []domainexpense.Participant{
					{PersonID: aliceID},
					{PersonID: bobID},
				},
				Items: []domainexpense.ItemInput{},
			},
		},
		{
			name: "USD to JPY fitting amounts",
			expense: domainexpense.Expense{
				Currency:    "USD",
				TotalMinor:  1000,
				ExtrasMinor: 100,
				SplitMethod: domainsplit.MethodEqual,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 1000}},
				Shares:      []domainexpense.Share{{Person: alice, OwedMinor: 1000}},
			},
			target: "JPY",
			want: domainexpense.RestatedMoney{
				Currency:     "JPY",
				TotalMinor:   10,
				ExtrasMinor:  1,
				Payers:       []domainexpense.Payer{{Person: alice, PaidMinor: 10}},
				Participants: []domainexpense.Participant{{PersonID: aliceID}},
				Items:        []domainexpense.ItemInput{},
			},
		},
		{
			name: "USD to JPY amount that does not fit",
			expense: domainexpense.Expense{
				Currency:    "USD",
				TotalMinor:  1055,
				SplitMethod: domainsplit.MethodEqual,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 1055}},
				Shares:      []domainexpense.Share{{Person: alice, OwedMinor: 1055}},
			},
			target:     "JPY",
			wantErr:    "amount 10.55 USD does not fit JPY",
			wantFields: []domainexpense.RestateField{domainexpense.RestateFieldTotal, domainexpense.RestateFieldPayer},
		},
		{
			name: "EUR to USD same decimals",
			expense: domainexpense.Expense{
				Currency:    "EUR",
				TotalMinor:  8420,
				SplitMethod: domainsplit.MethodEqual,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 8420}},
				Shares:      []domainexpense.Share{{Person: alice, OwedMinor: 8420}},
			},
			target: "USD",
			want: domainexpense.RestatedMoney{
				Currency:     "USD",
				TotalMinor:   8420,
				Payers:       []domainexpense.Payer{{Person: alice, PaidMinor: 8420}},
				Participants: []domainexpense.Participant{{PersonID: aliceID}},
				Items:        []domainexpense.ItemInput{},
			},
		},
		{
			name: "exact values rescaled JPY to USD",
			expense: domainexpense.Expense{
				Currency:    "JPY",
				TotalMinor:  1000,
				SplitMethod: domainsplit.MethodExact,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 1000}},
				Shares: []domainexpense.Share{
					{Person: alice, OwedMinor: 600, Value: "600"},
					{Person: bob, OwedMinor: 400, Value: "400"},
				},
			},
			target: "USD",
			want: domainexpense.RestatedMoney{
				Currency:   "USD",
				TotalMinor: 100000,
				Payers:     []domainexpense.Payer{{Person: alice, PaidMinor: 100000}},
				Participants: []domainexpense.Participant{
					{PersonID: aliceID, Value: "60000"},
					{PersonID: bobID, Value: "40000"},
				},
				Items: []domainexpense.ItemInput{},
			},
		},
		{
			name: "adjustment values rescaled USD to JPY",
			expense: domainexpense.Expense{
				Currency:    "USD",
				TotalMinor:  1000,
				SplitMethod: domainsplit.MethodAdjustment,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 1000}},
				Shares: []domainexpense.Share{
					{Person: alice, OwedMinor: 600, Value: "100"},
					{Person: bob, OwedMinor: 400, Value: "-100"},
				},
			},
			target: "JPY",
			want: domainexpense.RestatedMoney{
				Currency:   "JPY",
				TotalMinor: 10,
				Payers:     []domainexpense.Payer{{Person: alice, PaidMinor: 10}},
				Participants: []domainexpense.Participant{
					{PersonID: aliceID, Value: "1"},
					{PersonID: bobID, Value: "-1"},
				},
				Items: []domainexpense.ItemInput{},
			},
		},
		{
			name: "extras and items JPY to USD",
			expense: domainexpense.Expense{
				Currency:    "JPY",
				TotalMinor:  1100,
				ExtrasMinor: 100,
				SplitMethod: domainsplit.MethodItemized,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 1100}},
				Shares:      []domainexpense.Share{{Person: alice, OwedMinor: 1100}},
				Items: []domainexpense.Item{
					{ID: itemID, Name: "Pasta", AmountMinor: 1000, People: []domainuser.User{alice}},
				},
			},
			target: "USD",
			want: domainexpense.RestatedMoney{
				Currency:     "USD",
				TotalMinor:   110000,
				ExtrasMinor:  10000,
				Payers:       []domainexpense.Payer{{Person: alice, PaidMinor: 110000}},
				Participants: []domainexpense.Participant{{PersonID: aliceID}},
				Items: []domainexpense.ItemInput{
					{ID: itemID, Name: "Pasta", AmountMinor: 100000, PersonIDs: []uuid.UUID{aliceID}},
				},
			},
		},
		{
			name: "percent values stay USD to JPY",
			expense: domainexpense.Expense{
				Currency:    "USD",
				TotalMinor:  1000,
				SplitMethod: domainsplit.MethodPercent,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 1000}},
				Shares: []domainexpense.Share{
					{Person: alice, OwedMinor: 500, Value: "50"},
					{Person: bob, OwedMinor: 500, Value: "50.0000"},
				},
			},
			target: "JPY",
			want: domainexpense.RestatedMoney{
				Currency:   "JPY",
				TotalMinor: 10,
				Payers:     []domainexpense.Payer{{Person: alice, PaidMinor: 10}},
				Participants: []domainexpense.Participant{
					{PersonID: aliceID, Value: "50"},
					{PersonID: bobID, Value: "50.0000"},
				},
				Items: []domainexpense.ItemInput{},
			},
		},
		{
			name: "shares values stay JPY to USD",
			expense: domainexpense.Expense{
				Currency:    "JPY",
				TotalMinor:  300,
				SplitMethod: domainsplit.MethodShares,
				Payers:      []domainexpense.Payer{{Person: alice, PaidMinor: 300}},
				Shares: []domainexpense.Share{
					{Person: alice, OwedMinor: 200, Value: "2"},
					{Person: bob, OwedMinor: 100, Value: "1.5"},
				},
			},
			target: "USD",
			want: domainexpense.RestatedMoney{
				Currency:   "USD",
				TotalMinor: 30000,
				Payers:     []domainexpense.Payer{{Person: alice, PaidMinor: 30000}},
				Participants: []domainexpense.Participant{
					{PersonID: aliceID, Value: "2"},
					{PersonID: bobID, Value: "1.5"},
				},
				Items: []domainexpense.ItemInput{},
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got, err := tt.expense.RestatedIn(tt.target)
			if tt.wantErr != "" {
				if err == nil {
					t.Fatalf("RestatedIn succeeded, want error containing %q", tt.wantErr)
				}
				if !errors.Is(err, domainexpense.ErrAmountDoesNotFitCurrency) {
					t.Fatalf("RestatedIn error = %v, want ErrAmountDoesNotFitCurrency", err)
				}
				var restateErr *domainexpense.RestateError
				if !errors.As(err, &restateErr) {
					t.Fatalf("RestatedIn error = %T, want *RestateError", err)
				}
				fields := make([]domainexpense.RestateField, 0, len(restateErr.Failures))
				for _, failure := range restateErr.Failures {
					fields = append(fields, failure.Field)
				}
				if diff := cmp.Diff(tt.wantFields, fields); diff != "" {
					t.Fatalf("RestatedIn failure fields mismatch (-want +got): %s", diff)
				}
				if gotStr := err.Error(); !strings.Contains(gotStr, tt.wantErr) {
					t.Fatalf("RestatedIn error = %q, want containing %q", gotStr, tt.wantErr)
				}

				return
			}
			if err != nil {
				t.Fatalf("RestatedIn: %v", err)
			}
			if diff := cmp.Diff(tt.want, got); diff != "" {
				t.Fatalf("RestatedIn mismatch (-want +got): %s", diff)
			}
		})
	}
}
