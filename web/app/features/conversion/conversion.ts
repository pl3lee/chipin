import type {
  ConvertedBalancesBody,
  ConvertedExpense,
  GetV1ConversionsPreviewParams,
  MoneyBody,
} from "~/generated/api/model"

export type ConvertedAmount = {
  amountMinor: number
  currency: string
  ratesDate: string
}

export type ConversionScope =
  | { groupId: string; name: string }
  | { name: string; personId: string }

export const toConvertedAmount = (
  converted: ConvertedBalancesBody | null | undefined
): ConvertedAmount | null =>
  converted
    ? {
        amountMinor: converted.amount_minor,
        currency: converted.currency,
        ratesDate: converted.rates_date,
      }
    : null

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

export const conversionRatesSentence = (target: string, ratesDate: string) =>
  `Rates of ${ratesDateLabel(ratesDate)}. Balances in other currencies become ${target}.`

export const conversionScopeTitle = (scope: ConversionScope): string =>
  "personId" in scope ? "Convert direct balance" : "Convert balances"

export const conversionScopeParams = (
  scope: ConversionScope,
  currency: string
): GetV1ConversionsPreviewParams =>
  "personId" in scope
    ? { currency, person_id: scope.personId }
    : { currency, group_id: scope.groupId }

export type ScopeBalanceLine = {
  balances: readonly MoneyBody[] | null
}

// A conversion has work to do whenever somebody holds a non-zero balance in a
// currency other than the target, even if the scope's totals cancel out.
export const holdsConvertibleBalance = (
  people: readonly ScopeBalanceLine[] | null | undefined,
  target: string
): boolean =>
  (people ?? []).some((person) =>
    (person.balances ?? []).some(
      (balance) => balance.amount_minor !== 0 && balance.currency !== target
    )
  )
