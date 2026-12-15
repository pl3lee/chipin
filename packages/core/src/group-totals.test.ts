import { describe, expect, it } from "vitest"
import { rangeFilters, TOTALS_PRESETS, totalsRange } from "./group-totals"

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
