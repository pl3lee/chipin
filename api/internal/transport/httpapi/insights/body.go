package insights

import (
	insightservice "github.com/pl3lee/chipin/api/internal/service/insights"
	expensetransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/expensetransport"
	persontransport "github.com/pl3lee/chipin/api/internal/transport/httpapi/persontransport"
)

type CategoryAmountBody struct {
	Category    string `json:"category"`
	AmountMinor int64  `json:"amount_minor"`
}

type MonthAmountBody struct {
	Month        string `json:"month"`
	MyShareMinor int64  `json:"my_share_minor"`
	PaidMinor    int64  `json:"paid_minor"`
}

type InsightsResponseBody struct {
	Currency          string                     `json:"currency"`
	Approximate       bool                       `json:"approximate"`
	RatesDate         *string                    `json:"rates_date"`
	LeftOutCurrencies []string                   `json:"left_out_currencies"`
	MyShareMinor      int64                      `json:"my_share_minor"`
	PaidMinor         int64                      `json:"paid_minor"`
	ByCategory        []CategoryAmountBody       `json:"by_category"`
	ByMonth           []MonthAmountBody          `json:"by_month"`
	TopExpenses       []expensetransport.Expense `json:"top_expenses"`
}

type GroupTotalsMemberBody struct {
	Person     persontransport.Person `json:"person"`
	PaidMinor  int64                  `json:"paid_minor"`
	ShareMinor int64                  `json:"share_minor"`
}

type GroupTotalBody struct {
	Currency   string                  `json:"currency"`
	SpentMinor int64                   `json:"spent_minor"`
	Members    []GroupTotalsMemberBody `json:"members"`
}

type GroupTotalsResponseBody struct {
	Totals []GroupTotalBody `json:"totals"`
}

func newInsightsResponseBody(output insightservice.InsightsOutput) InsightsResponseBody {
	byCategory := make([]CategoryAmountBody, 0, len(output.ByCategory))
	for _, amount := range output.ByCategory {
		byCategory = append(byCategory, CategoryAmountBody{
			Category:    string(amount.Category),
			AmountMinor: amount.AmountMinor,
		})
	}
	byMonth := make([]MonthAmountBody, 0, len(output.ByMonth))
	for _, amount := range output.ByMonth {
		byMonth = append(byMonth, MonthAmountBody{
			Month:        amount.Month,
			MyShareMinor: amount.MyShareMinor,
			PaidMinor:    amount.PaidMinor,
		})
	}

	leftOutCurrencies := make([]string, 0, len(output.LeftOutCurrencies))
	for _, currency := range output.LeftOutCurrencies {
		leftOutCurrencies = append(leftOutCurrencies, currency.String())
	}

	var ratesDate *string
	if output.RatesDate != "" {
		ratesDate = &output.RatesDate
	}

	return InsightsResponseBody{
		Currency:          output.Currency.String(),
		Approximate:       output.Approximate,
		RatesDate:         ratesDate,
		LeftOutCurrencies: leftOutCurrencies,
		MyShareMinor:      output.MyShareMinor,
		PaidMinor:         output.PaidMinor,
		ByCategory:        byCategory,
		ByMonth:           byMonth,
		TopExpenses:       expensetransport.NewExpenses(output.TopExpenses),
	}
}

func newGroupTotalsResponseBody(output insightservice.GroupTotalsOutput) GroupTotalsResponseBody {
	totals := make([]GroupTotalBody, 0, len(output.Totals))
	for _, total := range output.Totals {
		members := make([]GroupTotalsMemberBody, 0, len(total.Members))
		for _, member := range total.Members {
			members = append(members, GroupTotalsMemberBody{
				Person:     persontransport.New(member.Person),
				PaidMinor:  member.PaidMinor,
				ShareMinor: member.ShareMinor,
			})
		}
		totals = append(totals, GroupTotalBody{
			Currency:   total.Currency.String(),
			SpentMinor: total.SpentMinor,
			Members:    members,
		})
	}

	return GroupTotalsResponseBody{Totals: totals}
}
