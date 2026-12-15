import { describe, expect, it } from "vitest"

import { spentByCurrency } from "./group-totals"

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
