package mcp

import (
	"strconv"
	"strings"

	"github.com/pl3lee/chipin/api/internal/domain/money"
	domainsplit "github.com/pl3lee/chipin/api/internal/domain/split"
)

// parseAmount converts a decimal string such as "84.20" into minor units of the
// currency, the way every MCP argument is written.
func parseAmount(raw string, currency money.Currency) (int64, error) {
	amount, err := money.ParseDecimal(raw, currency)
	if err != nil {
		return 0, badArgErrorf("amount %q is not a valid %s amount: use a decimal string such as %q", strings.TrimSpace(raw), currency, money.FormatDecimal(1234, currency))
	}

	return amount, nil
}

// decimalAmount renders minor units as the decimal string MCP returns, such as
// "84.20" or "-1200" for JPY.
func decimalAmount(minor int64, currency money.Currency) string {
	return money.FormatDecimal(minor, currency)
}

// moneyAmount renders minor units with the currency for a human sentence, such
// as "84.20 USD".
func moneyAmount(minor int64, currency money.Currency) string {
	return money.FormatDecimal(minor, currency) + " " + currency.String()
}

// splitValue converts one participant value from the MCP wire form into the
// value internal/domain/split expects for the method: minor units as a whole
// number for exact and adjustment, the decimal itself for percent and shares,
// and nothing for equal and itemized.
func splitValue(method domainsplit.Method, raw string, currency money.Currency) (string, error) {
	trimmed := strings.TrimSpace(raw)
	switch method {
	case domainsplit.MethodExact, domainsplit.MethodAdjustment:
		if trimmed == "" {
			return "", badArgErrorf("%s participants need a value: the %s amount each person owes as a decimal string", method, currency)
		}
		amount, err := parseAmount(trimmed, currency)
		if err != nil {
			return "", err
		}

		return strconv.FormatInt(amount, 10), nil
	case domainsplit.MethodPercent, domainsplit.MethodShares:
		if trimmed == "" {
			return "", badArgErrorf("%s participants need a value: a decimal such as \"33.3333\"", method)
		}

		return trimmed, nil
	default:
		return "", nil
	}
}
