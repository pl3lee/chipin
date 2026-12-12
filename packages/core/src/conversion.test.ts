import { describe, expect, it } from "vitest"

import { toConvertedAmount } from "./conversion"

describe("toConvertedAmount", () => {
  it("drops the API's snake case for a row label", () => {
    expect(
      toConvertedAmount({
        amount_minor: 16187,
        currency: "USD",
        rates_date: "2026-11-27",
      })
    ).toEqual({ amountMinor: 16187, currency: "USD", ratesDate: "2026-11-27" })
    expect(toConvertedAmount(null)).toBeNull()
  })
})
