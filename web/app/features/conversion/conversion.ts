import {
  balancesAlreadyInCurrency,
  type ConvertedAmount,
  canConvertBalances,
} from "@chipin/core/conversion"
import type {
  ConvertedExpense,
  GetV1ConversionsPreviewParams,
  MoneyBody,
} from "@chipin/core/generated/model"

export type ConversionScope =
  | { groupId: string; name: string }
  | { name: string; personId: string }

export const expenseConvertedAmount = (
  converted: ConvertedExpense | undefined
): ConvertedAmount | null =>
  converted
    ? {
        amountMinor: converted.total_minor,
        currency: converted.currency,
        ratesDate: converted.rates_date,
      }
    : null

const RATES_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})/

const DAY_MONTH_YEAR = {
  day: "numeric",
  month: "short",
  year: "numeric",
} as const

const dateLabel = (date: Date, timeZone?: string) =>
  new Intl.DateTimeFormat("en-GB", { ...DAY_MONTH_YEAR, timeZone }).format(date)

export const ratesDateLabel = (value: string): string => {
  const match = RATES_DATE_PATTERN.exec(value)
  if (!match) {
    return value
  }

  return dateLabel(
    new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  )
}

export const convertedOnLabel = (value: string, timeZone?: string): string => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return value
  }

  return dateLabel(date, timeZone)
}

export const convertedAtRates = (ratesDate: string) =>
  `Converted at rates of ${ratesDateLabel(ratesDate)}`

export const conversionTitle = (currency: string) => `Converted to ${currency}`

export const conversionScopeTitle = (currency: string): string =>
  `Convert balances to ${currency}`

export const conversionScopeParams = (
  scope: ConversionScope,
  currency: string
): GetV1ConversionsPreviewParams =>
  "personId" in scope
    ? { currency, person_id: scope.personId }
    : { currency, group_id: scope.groupId }

export const conversionRecoveryKey = (meId: string, scope: ConversionScope) =>
  `chipin:conversion:${JSON.stringify(["personId" in scope ? "direct" : "group", meId, "personId" in scope ? scope.personId : scope.groupId])}`

export const readConversionRecovery = (storage: Storage, key: string) => {
  const currency = storage.getItem(key)
  if (currency !== null && !/^[A-Z]{3}$/.test(currency)) {
    throw new Error("Invalid conversion recovery marker.")
  }
  return currency
}

export const refreshConversionRecovery = async (
  currency: string,
  refreshBalances: () => Promise<readonly MoneyBody[] | null>,
  refreshPreview: () => Promise<boolean | "missing-rate" | "rates-unavailable">
) => {
  const balances = await refreshBalances()
  if (balances === null) {
    return "failed"
  }
  if (
    !canConvertBalances(balances) ||
    balancesAlreadyInCurrency(balances, currency)
  ) {
    return "nothing-to-convert"
  }
  const result = await refreshPreview()
  return typeof result === "string" ? result : result ? "refreshed" : "failed"
}
