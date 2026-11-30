import type {
  ConvertedExpense,
  Expense,
  LegBody,
  MoneyBody,
} from "@/generated/api/model"

import { parseISODate } from "./date"
import { formatMoney, normalizeCurrency } from "./money"

export type ConvertedAmount = {
  amountMinor: number
  currency: string
}

export const formatRatesDate = (ratesDate: string): string => {
  const date = parseISODate(ratesDate)
  if (!date) {
    return ratesDate
  }

  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date)
}

export const ratesSentence = (ratesDate: string): string =>
  `Converted at rates of ${formatRatesDate(ratesDate)}`

export const ratesLabel = (ratesDate: string): string =>
  `Rates of ${formatRatesDate(ratesDate)}`

export const ratesNote = (currency: string, ratesDate: string): string =>
  `${ratesLabel(ratesDate)}. Balances in other currencies become ${currency}.`

export const approximateMoney = (
  amountMinor: number,
  currency: string
): string => `≈ ${formatMoney(amountMinor, currency)}`

export const approximateMoneyLabel = (
  amountMinor: number,
  currency: string,
  ratesDate: string
): string =>
  `${approximateMoney(amountMinor, currency)}. ${ratesSentence(ratesDate)}`

export const conversionTitle = (currency: string): string =>
  `Converted to ${currency}`

export const shouldOfferConversion = (
  balances: readonly MoneyBody[] | null | undefined,
  target: string
): boolean => {
  const targetCurrency = normalizeCurrency(target)

  return (balances ?? []).some(
    (balance) =>
      balance.amount_minor !== 0 &&
      normalizeCurrency(balance.currency) !== targetCurrency
  )
}

export const conversionSourceText = (leg: LegBody): string =>
  (leg.from ?? [])
    .map((money) => formatMoney(money.amount_minor, money.currency))
    .join(" · ")

// A row shows my effect when it reports one, the total otherwise. The effect is
// a magnitude under a "you lent" or "you borrowed" label.
export const expenseConvertedAmount = (
  expense: Expense
): ConvertedAmount | null => {
  const converted = expense.converted
  if (!converted || expense.kind === "conversion") {
    return null
  }

  return {
    amountMinor:
      expense.my_effect_minor === 0
        ? converted.total_minor
        : Math.abs(converted.my_effect_minor),
    currency: converted.currency,
  }
}

export const convertedExpenseLine = (converted: ConvertedExpense): string =>
  `${approximateMoney(converted.total_minor, converted.currency)} total · your share ${approximateMoney(converted.my_share_minor, converted.currency)} · rates of ${formatRatesDate(converted.rates_date)}`
