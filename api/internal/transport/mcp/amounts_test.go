package mcp

import (
	"testing"

	"github.com/google/go-cmp/cmp"
	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
	"github.com/stretchr/testify/require"
)

func TestParseAmount(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		raw      string
		currency money.Currency
		want     int64
		wantErr  string
	}{
		{name: "two decimals", raw: "84.20", currency: "USD", want: 8420},
		{name: "whole amount", raw: "12", currency: "USD", want: 1200},
		{name: "one decimal", raw: "12.3", currency: "USD", want: 1230},
		{name: "whitespace", raw: " 1.05 ", currency: "EUR", want: 105},
		{name: "yen has no minor unit", raw: "1200", currency: "JPY", want: 1200},
		{name: "dinar has three", raw: "1.234", currency: "KWD", want: 1234},
		{name: "negative", raw: "-3.50", currency: "USD", want: -350},
		{
			name:     "too many decimals",
			raw:      "1.234",
			currency: "USD",
			wantErr:  `amount "1.234" is not a valid USD amount: use a decimal string such as "12.34"`,
		},
		{
			name:     "yen rejects decimals",
			raw:      "12.00",
			currency: "JPY",
			wantErr:  `amount "12.00" is not a valid JPY amount: use a decimal string such as "1234"`,
		},
		{
			name:     "empty",
			raw:      " ",
			currency: "USD",
			wantErr:  `amount "" is not a valid USD amount: use a decimal string such as "12.34"`,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := parseAmount(test.raw, test.currency)
			if test.wantErr != "" {
				require.EqualError(t, err, test.wantErr)
				return
			}
			require.NoError(t, err)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("parseAmount(%q) mismatch (-want +got):\n%s", test.raw, diff)
			}
		})
	}
}

func TestFormatAmount(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		minor    int64
		currency money.Currency
		want     string
	}{
		{name: "usd", minor: 8420, currency: "USD", want: "84.20"},
		{name: "negative", minor: -105, currency: "USD", want: "-1.05"},
		{name: "yen", minor: 1200, currency: "JPY", want: "1200"},
		{name: "bhd", minor: 1234, currency: "BHD", want: "1.234"},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			if diff := cmp.Diff(test.want, decimalAmount(test.minor, test.currency)); diff != "" {
				t.Errorf("decimalAmount mismatch (-want +got):\n%s", diff)
			}
			wantMoney := test.want + " " + test.currency.String()
			if diff := cmp.Diff(wantMoney, moneyAmount(test.minor, test.currency)); diff != "" {
				t.Errorf("moneyAmount mismatch (-want +got):\n%s", diff)
			}
		})
	}
}

func TestSplitValue(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name     string
		method   domainsplit.Method
		raw      string
		currency money.Currency
		want     string
		wantErr  string
	}{
		{name: "exact amount becomes minor units", method: domainsplit.MethodExact, raw: "28.07", currency: "USD", want: "2807"},
		{name: "adjustment keeps the sign", method: domainsplit.MethodAdjustment, raw: "-5.00", currency: "USD", want: "-500"},
		{name: "percent passes through", method: domainsplit.MethodPercent, raw: "33.3333", currency: "USD", want: "33.3333"},
		{name: "shares pass through", method: domainsplit.MethodShares, raw: "2", currency: "USD", want: "2"},
		{name: "equal carries no value", method: domainsplit.MethodEqual, raw: "", currency: "USD", want: ""},
		{name: "itemized carries no value", method: domainsplit.MethodItemized, raw: "ignored", currency: "USD", want: ""},
		{
			name:     "exact needs a value",
			method:   domainsplit.MethodExact,
			raw:      "",
			currency: "USD",
			wantErr:  "exact participants need a value: the USD amount each person owes as a decimal string",
		},
		{
			name:     "exact value must be an amount",
			method:   domainsplit.MethodExact,
			raw:      "28.071",
			currency: "USD",
			wantErr:  `amount "28.071" is not a valid USD amount: use a decimal string such as "12.34"`,
		},
		{
			name:     "shares need a value",
			method:   domainsplit.MethodShares,
			raw:      "",
			currency: "USD",
			wantErr:  `shares participants need a value: a decimal such as "33.3333"`,
		},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			t.Parallel()

			got, err := splitValue(test.method, test.raw, test.currency)
			if test.wantErr != "" {
				require.EqualError(t, err, test.wantErr)
				return
			}
			require.NoError(t, err)
			if diff := cmp.Diff(test.want, got); diff != "" {
				t.Errorf("splitValue(%q) mismatch (-want +got):\n%s", test.raw, diff)
			}
		})
	}
}
