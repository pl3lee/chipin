import {
  balancesAlreadyInCurrency,
  type ConvertedAmount,
  canConvertBalances,
  isDefiniteConversionRejection,
} from "@chipin/core/conversion"
import type {
  ConvertedExpense,
  Expense,
  MoneyBody,
} from "@chipin/core/generated/model"
import { formatMoney } from "@chipin/core/money"
import { ApiError } from "@/api/api-error"
import { formatLongISODate } from "./date"

export const formatRatesDate = (ratesDate: string): string =>
  formatLongISODate(ratesDate) ?? ratesDate

export const ratesSentence = (ratesDate: string): string =>
  `Converted at rates of ${formatRatesDate(ratesDate)}`

export const ratesLabel = (ratesDate: string): string =>
  `Rates of ${formatRatesDate(ratesDate)}`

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
    ratesDate: converted.rates_date,
  }
}

export const convertedExpenseLine = (converted: ConvertedExpense): string =>
  `${approximateMoney(converted.total_minor, converted.currency)} total · your share ${approximateMoney(converted.my_share_minor, converted.currency)} · rates of ${formatRatesDate(converted.rates_date)}`

export const conversionWriteOutcome = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 0 ||
    isDefiniteConversionRejection(error.status, error.data))
    ? "unsaved"
    : "unknown"

type ConversionSessionIdentity = {
  origin: string | null
  token: string | null
  phase: string
}

export function createConversionSessionTracker(
  initial: ConversionSessionIdentity
) {
  let session = initial
  let owner = 0
  return {
    current: () => owner,
    update(next: ConversionSessionIdentity) {
      if (
        next.origin !== session.origin ||
        next.token !== session.token ||
        next.phase !== session.phase
      ) {
        session = next
        owner += 1
      }
      return owner
    },
  }
}

export async function refreshConversionPreview(
  currency: string,
  loadBalances: () => Promise<readonly MoneyBody[]>,
  loadPreview: () => Promise<void>,
  allowAlternateTarget = false
) {
  const balances = await loadBalances()
  if (
    canConvertBalances(balances) &&
    !balancesAlreadyInCurrency(balances, currency)
  ) {
    try {
      await loadPreview()
    } catch (error) {
      if (
        allowAlternateTarget &&
        error instanceof ApiError &&
        isDefiniteConversionRejection(error.status, error.data) &&
        typeof error.data === "object" &&
        error.data !== null &&
        "key" in error.data
      ) {
        if (error.status === 422 && error.data.key === "invalid_currency") {
          return "target-unavailable"
        }
        if (error.status === 503 && error.data.key === "rates_unavailable") {
          return "rates-unavailable"
        }
      }
      throw error
    }
  }
}
