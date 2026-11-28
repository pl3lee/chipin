import { describe, expect, it } from "vitest"

import { rangeFilters, spentByCurrency, totalsRange } from "./group-totals"

const today = new Date(2026, 10, 26)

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
    expect(
      rangeFilters({ dateFrom: "2026-01-01", dateTo: "2026-02-01" })
    ).toEqual({ date_from: "2026-01-01", date_to: "2026-02-01" })
  })
})

describe("spentByCurrency", () => {
  it("drops currencies with no spend and sorts by code", () => {
    expect(
      spentByCurrency([
        { currency: "USD", members: null, spent_minor: 0 },
        { currency: "EUR", members: null, spent_minor: 9810 },
        { currency: "GBP", members: null, spent_minor: 300 },
      ])
    ).toEqual([
      { amountMinor: 9810, currency: "EUR" },
      { amountMinor: 300, currency: "GBP" },
    ])
  })

  it("treats a missing list as no spend", () => {
    expect(spentByCurrency(null)).toEqual([])
  })
})
