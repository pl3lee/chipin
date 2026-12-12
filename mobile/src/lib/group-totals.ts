import type { GroupTotalBody } from "@chipin/core/generated/model"
import type { CurrencyAmount } from "./balance"
import { outstandingBalances } from "./balance"
import { dateToISO } from "./date"

export type TotalsPreset =
  | "this-month"
  | "last-3-months"
  | "this-year"
  | "all-time"

export type TotalsRange = {
  dateFrom: string | null
  dateTo: string | null
}

export type TotalsFilters = {
  date_from?: string
  date_to?: string
}

// The segment control shows the short label; the spoken label is the full one,
// so all four ranges fit one row on every profile.
export const TOTALS_PRESETS: readonly {
  id: TotalsPreset
  label: string
  short: string
}[] = [
  { id: "this-month", label: "This month", short: "1M" },
  { id: "last-3-months", label: "Last 3 months", short: "3M" },
  { id: "this-year", label: "This year", short: "1Y" },
  { id: "all-time", label: "All time", short: "All" },
]

export const totalsRange = (preset: TotalsPreset, today: Date): TotalsRange => {
  const dateTo = dateToISO(today)

  switch (preset) {
    case "this-month":
      return {
        dateFrom: dateToISO(new Date(today.getFullYear(), today.getMonth(), 1)),
        dateTo,
      }
    case "last-3-months":
      return {
        dateFrom: dateToISO(
          new Date(today.getFullYear(), today.getMonth() - 2, 1)
        ),
        dateTo,
      }
    case "this-year":
      return {
        dateFrom: dateToISO(new Date(today.getFullYear(), 0, 1)),
        dateTo,
      }
    default:
      return { dateFrom: null, dateTo: null }
  }
}

export const rangeFilters = (range: TotalsRange): TotalsFilters => ({
  ...(range.dateFrom ? { date_from: range.dateFrom } : {}),
  ...(range.dateTo ? { date_to: range.dateTo } : {}),
})

export const spentByCurrency = (
  totals: readonly GroupTotalBody[] | null | undefined
): CurrencyAmount[] =>
  outstandingBalances(
    (totals ?? []).map((total) => ({
      amount_minor: total.spent_minor,
      currency: total.currency,
    }))
  )
