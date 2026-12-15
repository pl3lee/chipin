import { todayISO } from "./date"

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

export const TOTALS_PRESETS: readonly { id: TotalsPreset; label: string }[] = [
  { id: "this-month", label: "This month" },
  { id: "last-3-months", label: "Last 3 months" },
  { id: "this-year", label: "This year" },
  { id: "all-time", label: "All time" },
]

export const TOTALS_LEGEND_MY_SHARE = "My share"
export const TOTALS_LEGEND_I_PAID = "I paid"
export const TOTALS_NO_EXPENSES_TITLE = "No expenses yet"
export const TOTALS_NO_SPENDING_TITLE = "No spending in this range"

export const totalsRange = (preset: TotalsPreset, today: Date): TotalsRange => {
  const dateTo = todayISO(today)

  switch (preset) {
    case "this-month":
      return {
        dateFrom: todayISO(new Date(today.getFullYear(), today.getMonth(), 1)),
        dateTo,
      }
    case "last-3-months":
      return {
        dateFrom: todayISO(
          new Date(today.getFullYear(), today.getMonth() - 2, 1)
        ),
        dateTo,
      }
    case "this-year":
      return {
        dateFrom: todayISO(new Date(today.getFullYear(), 0, 1)),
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
