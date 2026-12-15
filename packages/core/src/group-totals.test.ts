import { describe, expect, it } from "vitest"
import {
  rangeFilters,
  TOTALS_LEGEND_I_PAID,
  TOTALS_LEGEND_MY_SHARE,
  TOTALS_NO_EXPENSES_TITLE,
  TOTALS_NO_SPENDING_TITLE,
  TOTALS_PRESETS,
  totalsRange,
} from "./group-totals"

const today = new Date(2026, 10, 26)

describe("TOTALS_PRESETS", () => {
  it("labels periods in plain words", () => {
    expect(TOTALS_PRESETS.map((preset) => preset.label)).toEqual([
      "This month",
      "Last 3 months",
      "This year",
      "All time",
    ])
  })
})

describe("totals copy", () => {
  it("keeps the legend in sentence case and separates the two empties", () => {
    expect(TOTALS_LEGEND_MY_SHARE).toBe("My share")
    expect(TOTALS_LEGEND_I_PAID).toBe("I paid")
    expect(TOTALS_NO_EXPENSES_TITLE).toBe("No expenses yet")
    expect(TOTALS_NO_SPENDING_TITLE).toBe("No spending in this range")
  })
})

describe("totalsRange", () => {
  it("starts this month on the first", () => {
    expect(totalsRange("this-month", today)).toEqual({
      dateFrom: "2026-11-01",
      dateTo: "2026-11-26",
    })
  })

  it("covers three calendar months including this one", () => {
    expect(totalsRange("last-3-months", today)).toEqual({
      dateFrom: "2026-09-01",
      dateTo: "2026-11-26",
    })
  })

  it("starts this year on January first", () => {
    expect(totalsRange("this-year", today)).toEqual({
      dateFrom: "2026-01-01",
      dateTo: "2026-11-26",
    })
  })

  it("has no bounds for all time", () => {
    expect(totalsRange("all-time", today)).toEqual({
      dateFrom: null,
      dateTo: null,
    })
  })

  it("rolls the three month window over a year boundary", () => {
    expect(totalsRange("last-3-months", new Date(2027, 0, 15))).toEqual({
      dateFrom: "2026-11-01",
      dateTo: "2027-01-15",
    })
  })
})

describe("rangeFilters", () => {
  it("omits empty bounds so the API sees no filter", () => {
    expect(rangeFilters({ dateFrom: null, dateTo: null })).toEqual({})
    expect(rangeFilters({ dateFrom: "2026-01-01", dateTo: null })).toEqual({
      date_from: "2026-01-01",
    })
  })
})
