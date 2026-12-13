package expense_test

import (
	"errors"
	"testing"
	"time"

	"github.com/google/go-cmp/cmp"
	"github.com/google/uuid"
	domaincategory "github.com/pl3lee/chipin/api/internal/domain/category"
	domainexpense "github.com/pl3lee/chipin/api/internal/domain/expense"
	domainmoney "github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	domainuser "github.com/pl3lee/chipin/api/internal/domain/user"
)

func date(t *testing.T, value string) time.Time {
	t.Helper()

	parsed, err := time.Parse(time.DateOnly, value)
	if err != nil {
		t.Fatalf("parse date %q: %v", value, err)
	}
	return parsed
}

func TestRepeatNext(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name   string
		repeat domainexpense.Repeat
		from   string
		want   string
	}{
		{name: "none keeps the date", repeat: domainexpense.RepeatNone, from: "2026-11-20", want: "2026-11-20"},
		{name: "weekly", repeat: domainexpense.RepeatWeekly, from: "2026-11-20", want: "2026-11-27"},
		{name: "weekly crosses a year", repeat: domainexpense.RepeatWeekly, from: "2026-12-29", want: "2027-01-05"},
		{name: "biweekly", repeat: domainexpense.RepeatBiweekly, from: "2026-11-20", want: "2026-12-04"},
		{name: "monthly keeps the day", repeat: domainexpense.RepeatMonthly, from: "2026-11-20", want: "2026-12-20"},
		{name: "monthly clamps the 31st", repeat: domainexpense.RepeatMonthly, from: "2026-01-31", want: "2026-02-28"},
		{name: "monthly clamps to a leap February", repeat: domainexpense.RepeatMonthly, from: "2024-01-31", want: "2024-02-29"},
		{name: "monthly clamps to a 30 day month", repeat: domainexpense.RepeatMonthly, from: "2026-08-31", want: "2026-09-30"},
		{name: "monthly crosses a year", repeat: domainexpense.RepeatMonthly, from: "2026-12-31", want: "2027-01-31"},
		{name: "yearly", repeat: domainexpense.RepeatYearly, from: "2026-11-20", want: "2027-11-20"},
		{name: "yearly february 29", repeat: domainexpense.RepeatYearly, from: "2024-02-29", want: "2025-02-28"},
		{name: "yearly february 29 into a leap year", repeat: domainexpense.RepeatYearly, from: "2027-02-28", want: "2028-02-28"},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got := tt.repeat.Next(date(t, tt.from))
			if diff := cmp.Diff(date(t, tt.want), got); diff != "" {
				t.Fatalf("Next mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestInputValidated(t *testing.T) {
	t.Parallel()

	valid := func() domainexpense.Input {
		return domainexpense.Input{
			Kind:        domainexpense.KindExpense,
			Description: "Dinner at Lupa",
			Category:    domaincategory.Dining,
			Currency:    domainmoney.Currency("USD"),
			TotalMinor:  8420,
			Date:        date(t, "2026-11-20"),
			Repeat:      domainexpense.RepeatNone,
			Payers: []domainexpense.Payer{{
				Person:    domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007001")},
				PaidMinor: 8420,
			}},
			Split: domainexpense.SplitInput{
				Method:       domainsplit.MethodEqual,
				Participants: []domainexpense.Participant{{PersonID: uuid.MustParse("0195df03-b401-7000-8000-000000007001")}},
			},
		}
	}

	tests := []struct {
		name    string
		mutate  func(*domainexpense.Input)
		wantErr error
	}{
		{name: "valid", mutate: func(*domainexpense.Input) {}},
		{name: "blank description", mutate: func(in *domainexpense.Input) { in.Description = "   " }, wantErr: domainexpense.ErrInvalidDescription},
		{name: "long description", mutate: func(in *domainexpense.Input) {
			for len(in.Description) < domainexpense.MaxDescriptionLength+1 {
				in.Description += "x"
			}
		}, wantErr: domainexpense.ErrInvalidDescription},
		{name: "zero total", mutate: func(in *domainexpense.Input) { in.TotalMinor = 0 }, wantErr: domainexpense.ErrInvalidTotal},
		{name: "bad currency", mutate: func(in *domainexpense.Input) { in.Currency = "usd" }, wantErr: domainexpense.ErrInvalidCurrency},
		{name: "missing date", mutate: func(in *domainexpense.Input) { in.Date = time.Time{} }, wantErr: domainexpense.ErrInvalidDate},
		{name: "unknown category", mutate: func(in *domainexpense.Input) { in.Category = "pizza" }, wantErr: domainexpense.ErrInvalidCategory},
		{name: "unknown repeat", mutate: func(in *domainexpense.Input) { in.Repeat = "daily" }, wantErr: domainexpense.ErrInvalidRepeat},
		{name: "payment repeats", mutate: func(in *domainexpense.Input) {
			in.Kind = domainexpense.KindPayment
			in.Repeat = domainexpense.RepeatMonthly
		}, wantErr: domainexpense.ErrPaymentRepeat},
		{name: "no payers", mutate: func(in *domainexpense.Input) { in.Payers = nil }, wantErr: domainexpense.ErrInvalidPayers},
		{name: "payer without id", mutate: func(in *domainexpense.Input) {
			in.Payers[0].Person.ID = uuid.Nil
		}, wantErr: domainexpense.ErrInvalidPerson},
		{name: "unknown split method", mutate: func(in *domainexpense.Input) { in.Split.Method = "even" }, wantErr: domainexpense.ErrInvalidSplit},
		{name: "participant without id", mutate: func(in *domainexpense.Input) {
			in.Split.Participants[0].PersonID = uuid.Nil
		}, wantErr: domainexpense.ErrInvalidPerson},
		{name: "item without name", mutate: func(in *domainexpense.Input) {
			in.Split.Items = []domainexpense.ItemInput{{Name: "  ", AmountMinor: 100, PersonIDs: []uuid.UUID{uuid.MustParse("0195df03-b401-7000-8000-000000007001")}}}
		}, wantErr: domainexpense.ErrInvalidItem},
		{name: "item assignee without id", mutate: func(in *domainexpense.Input) {
			in.Split.Items = []domainexpense.ItemInput{{Name: "Pasta", AmountMinor: 100, PersonIDs: []uuid.UUID{uuid.Nil}}}
		}, wantErr: domainexpense.ErrInvalidPerson},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			input := valid()
			tt.mutate(&input)
			_, err := input.Validated()
			if tt.wantErr == nil {
				if err != nil {
					t.Fatalf("unexpected error: %v", err)
				}
				return
			}
			if !errors.Is(err, tt.wantErr) {
				t.Fatalf("error %v is not %v", err, tt.wantErr)
			}
		})
	}
}

func TestInputValidatedGuessesCategory(t *testing.T) {
	t.Parallel()

	input := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Pizza with the team",
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  1000,
		Date:        date(t, "2026-11-20"),
		Repeat:      domainexpense.RepeatNone,
		Payers: []domainexpense.Payer{{
			Person:    domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007002")},
			PaidMinor: 1000,
		}},
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{{PersonID: uuid.MustParse("0195df03-b401-7000-8000-000000007002")}},
		},
	}

	validated, err := input.Validated()
	if err != nil {
		t.Fatalf("validate: %v", err)
	}
	if diff := cmp.Diff(domaincategory.Dining, validated.Category); diff != "" {
		t.Fatalf("category mismatch (-want +got):\n%s", diff)
	}
}

func TestInputComputedShares(t *testing.T) {
	t.Parallel()

	alex := uuid.MustParse("0195df03-b401-7000-8000-000000007003")
	sam := uuid.MustParse("0195df03-b401-7000-8000-000000007004")

	percent := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Rent",
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  10000,
		Date:        date(t, "2026-11-20"),
		Payers:      []domainexpense.Payer{{Person: domainuser.User{ID: alex}, PaidMinor: 10000}},
		Split: domainexpense.SplitInput{
			Method: domainsplit.MethodPercent,
			Participants: []domainexpense.Participant{
				{PersonID: alex, Value: "33.3333"},
				{PersonID: sam, Value: "66.6667"},
			},
		},
	}

	shares, err := percent.ComputedShares()
	if err != nil {
		t.Fatalf("compute shares: %v", err)
	}
	if diff := cmp.Diff([]domainexpense.Share{
		{Person: domainuser.User{ID: alex}, OwedMinor: 3333, Value: "33.3333"},
		{Person: domainuser.User{ID: sam}, OwedMinor: 6667, Value: "66.6667"},
	}, shares); diff != "" {
		t.Fatalf("shares mismatch (-want +got):\n%s", diff)
	}

	equal := percent
	equal.TotalMinor = 999
	equal.Split = domainexpense.SplitInput{
		Method:       domainsplit.MethodEqual,
		Participants: []domainexpense.Participant{{PersonID: alex}, {PersonID: sam}},
	}
	equal.Payers = []domainexpense.Payer{{Person: domainuser.User{ID: alex}, PaidMinor: 999}}
	shares, err = equal.ComputedShares()
	if err != nil {
		t.Fatalf("compute equal shares: %v", err)
	}
	if diff := cmp.Diff([]domainexpense.Share{
		{Person: domainuser.User{ID: alex}, OwedMinor: 500},
		{Person: domainuser.User{ID: sam}, OwedMinor: 499},
	}, shares); diff != "" {
		t.Fatalf("equal shares mismatch (-want +got):\n%s", diff)
	}
}

func TestInputComputedSharesKeepsSplitErrors(t *testing.T) {
	t.Parallel()

	alex := uuid.MustParse("0195df03-b401-7000-8000-000000007005")
	sam := uuid.MustParse("0195df03-b401-7000-8000-000000007006")
	input := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Dinner",
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  8420,
		Date:        date(t, "2026-11-20"),
		Payers:      []domainexpense.Payer{{Person: domainuser.User{ID: alex}, PaidMinor: 8000}},
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{{PersonID: alex}, {PersonID: sam}},
		},
	}

	_, err := input.ComputedShares()
	if !errors.Is(err, domainexpense.ErrInvalidSplit) {
		t.Fatalf("error %v is not ErrInvalidSplit", err)
	}
	if !errors.Is(err, domainsplit.ErrPayerTotal) {
		t.Fatalf("error %v does not keep the split sentinel", err)
	}
}

func TestChangedFields(t *testing.T) {
	t.Parallel()

	alex := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007007")}
	sam := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007008")}
	base := func() domainexpense.Expense {
		return domainexpense.Expense{
			ID:          uuid.MustParse("0195df03-b401-7000-8000-000000007009"),
			Kind:        domainexpense.KindExpense,
			Description: "Dinner",
			Category:    domaincategory.Dining,
			Currency:    domainmoney.Currency("USD"),
			TotalMinor:  2000,
			SplitMethod: domainsplit.MethodEqual,
			Date:        date(t, "2026-11-20"),
			Notes:       "with friends",
			Payers:      []domainexpense.Payer{{Person: alex, PaidMinor: 2000}},
			Shares:      []domainexpense.Share{{Person: alex, OwedMinor: 1000}, {Person: sam, OwedMinor: 1000}},
		}
	}

	tests := []struct {
		name   string
		change func(*domainexpense.Expense)
		want   []string
	}{
		{name: "nothing", change: func(*domainexpense.Expense) {}, want: []string{}},
		{name: "description", change: func(e *domainexpense.Expense) { e.Description = "Lunch" }, want: []string{"description"}},
		{name: "amount", change: func(e *domainexpense.Expense) { e.TotalMinor = 3000 }, want: []string{"amount"}},
		{name: "currency", change: func(e *domainexpense.Expense) { e.Currency = "EUR" }, want: []string{"currency"}},
		{name: "date", change: func(e *domainexpense.Expense) { e.Date = date(t, "2026-11-21") }, want: []string{"date"}},
		{name: "same day other time", change: func(e *domainexpense.Expense) {
			e.Date = e.Date.Add(5 * time.Hour)
		}, want: []string{}},
		{name: "category", change: func(e *domainexpense.Expense) { e.Category = domaincategory.Drinks }, want: []string{"category"}},
		{name: "payers", change: func(e *domainexpense.Expense) {
			e.Payers = []domainexpense.Payer{{Person: sam, PaidMinor: 2000}}
		}, want: []string{"payers"}},
		{name: "split", change: func(e *domainexpense.Expense) {
			e.Shares = []domainexpense.Share{{Person: alex, OwedMinor: 2000}}
		}, want: []string{"split"}},
		{name: "split method", change: func(e *domainexpense.Expense) { e.SplitMethod = domainsplit.MethodExact }, want: []string{"split"}},
		{name: "extras", change: func(e *domainexpense.Expense) { e.ExtrasMinor = 100 }, want: []string{"split"}},
		{name: "items", change: func(e *domainexpense.Expense) {
			e.Items = []domainexpense.Item{{Name: "Pasta", AmountMinor: 2000, People: []domainuser.User{alex}}}
		}, want: []string{"split"}},
		{name: "notes", change: func(e *domainexpense.Expense) { e.Notes = "solo" }, want: []string{"notes"}},
		{name: "group", change: func(e *domainexpense.Expense) {
			e.GroupID = uuid.MustParse("0195df03-b401-7000-8000-000000007010")
		}, want: []string{"group"}},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			before := base()
			after := base()
			tt.change(&after)
			if diff := cmp.Diff(tt.want, domainexpense.ChangedFields(before, after)); diff != "" {
				t.Fatalf("changed fields mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestPaymentInputValidated(t *testing.T) {
	t.Parallel()

	alex := uuid.MustParse("0195df03-b401-7000-8000-000000007011")
	sam := uuid.MustParse("0195df03-b401-7000-8000-000000007012")

	payment := domainexpense.PaymentInput{
		FromPersonID: alex,
		ToPersonID:   sam,
		Currency:     domainmoney.Currency("USD"),
		AmountMinor:  4210,
		Date:         date(t, "2026-11-20"),
		Notes:        "Lisbon",
	}
	input, err := payment.PaymentValidated()
	if err != nil {
		t.Fatalf("validate payment: %v", err)
	}
	validated, err := input.Validated()
	if err != nil {
		t.Fatalf("validate input: %v", err)
	}
	if diff := cmp.Diff(domainexpense.KindPayment, validated.Kind); diff != "" {
		t.Fatalf("kind mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff(domaincategory.Payment, validated.Category); diff != "" {
		t.Fatalf("category mismatch (-want +got):\n%s", diff)
	}
	shares, err := validated.ComputedShares()
	if err != nil {
		t.Fatalf("compute payment shares: %v", err)
	}
	if diff := cmp.Diff([]domainexpense.Share{{Person: domainuser.User{ID: sam}, OwedMinor: 4210, Value: "4210"}}, shares); diff != "" {
		t.Fatalf("shares mismatch (-want +got):\n%s", diff)
	}

	same := payment
	same.ToPersonID = alex
	if _, err := same.PaymentValidated(); !errors.Is(err, domainexpense.ErrSelfPayment) {
		t.Fatalf("error %v is not ErrSelfPayment", err)
	}

	missing := payment
	missing.ToPersonID = uuid.Nil
	if _, err := missing.PaymentValidated(); !errors.Is(err, domainexpense.ErrInvalidPerson) {
		t.Fatalf("error %v is not ErrInvalidPerson", err)
	}
}

func TestInputValidatedRejectsPaymentCategoryOnExpense(t *testing.T) {
	t.Parallel()

	input := domainexpense.Input{
		Kind:        domainexpense.KindExpense,
		Description: "Dinner",
		Category:    domaincategory.Payment,
		Currency:    domainmoney.Currency("USD"),
		TotalMinor:  1000,
		Date:        date(t, "2026-11-20"),
		Payers: []domainexpense.Payer{{
			Person:    domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007003")},
			PaidMinor: 1000,
		}},
		Split: domainexpense.SplitInput{
			Method:       domainsplit.MethodEqual,
			Participants: []domainexpense.Participant{{PersonID: uuid.MustParse("0195df03-b401-7000-8000-000000007003")}}},
	}

	_, err := input.Validated()
	if !errors.Is(err, domainexpense.ErrInvalidCategory) {
		t.Fatalf("error %v is not ErrInvalidCategory", err)
	}
}

func TestExpenseInvolvedPeople(t *testing.T) {
	t.Parallel()

	third := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007001"), Name: "Third"}
	first := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007002"), Name: "First"}
	second := domainuser.User{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007003"), Name: "Second"}

	expense := domainexpense.Expense{
		Payers: []domainexpense.Payer{{Person: third, PaidMinor: 100}},
		Shares: []domainexpense.Share{
			{Person: first, OwedMinor: 50},
			{Person: third, OwedMinor: 50},
		},
		Items: []domainexpense.Item{
			{ID: uuid.MustParse("0195df03-b401-7000-8000-000000007004"), People: []domainuser.User{second, first}},
			{People: []domainuser.User{{Name: "No ID"}}},
		},
	}

	if diff := cmp.Diff([]domainuser.User{third, first, second}, expense.InvolvedPeople()); diff != "" {
		t.Fatalf("InvolvedPeople() mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]uuid.UUID{third.ID, first.ID, second.ID}, expense.InvolvedPersonIDs()); diff != "" {
		t.Fatalf("InvolvedPersonIDs() mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]domainuser.User{}, domainexpense.Expense{}.InvolvedPeople()); diff != "" {
		t.Fatalf("empty InvolvedPeople() mismatch (-want +got):\n%s", diff)
	}
	if diff := cmp.Diff([]uuid.UUID{}, domainexpense.Expense{}.InvolvedPersonIDs()); diff != "" {
		t.Fatalf("empty InvolvedPersonIDs() mismatch (-want +got):\n%s", diff)
	}
}
