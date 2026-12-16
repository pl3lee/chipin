import { describe, expect, it } from "vitest"

import {
  conversionScopeParams,
  conversionTitle,
  convertedAtRates,
  convertedOnLabel,
  expenseConvertedAmount,
  ratesDateLabel,
} from "./conversion"

describe("ratesDateLabel", () => {
  it("writes the quote date the way the copy reads", () => {
    expect(ratesDateLabel("2026-11-27")).toBe("27 Nov 2026")
  })

  it("passes through a value it cannot parse", () => {
    expect(ratesDateLabel("today")).toBe("today")
  })

  it("labels an approximate figure with the rates it used", () => {
    expect(convertedAtRates("2026-11-27")).toBe(
      "Converted at rates of 27 Nov 2026"
    )
  })
})

describe("convertedOnLabel", () => {
  it("shows the day the viewer was in, not the UTC day", () => {
    expect(
      convertedOnLabel("2026-12-07T04:00:00Z", "America/Los_Angeles")
    ).toBe("6 Dec 2026")
    expect(convertedOnLabel("2026-12-07T04:00:00Z", "UTC")).toBe("7 Dec 2026")
  })
})

describe("conversion copy", () => {
  it("names the target currency in the row", () => {
    expect(conversionTitle("CAD")).toBe("Converted to CAD")
  })

  it("asks the preview for the scope the dialog was opened on", () => {
    expect(
      conversionScopeParams({ groupId: "g1", name: "Trip" }, "CAD")
    ).toEqual({ currency: "CAD", group_id: "g1" })
    expect(
      conversionScopeParams({ name: "Alex Chen", personId: "p1" }, "CAD")
    ).toEqual({ currency: "CAD", person_id: "p1" })
  })
})

describe("expenseConvertedAmount", () => {
  it("uses an expense's total, which is what a row shows", () => {
    expect(
      expenseConvertedAmount({
        currency: "CAD",
        my_effect_minor: 2105,
        my_share_minor: 2105,
        rates_date: "2026-11-27",
        total_minor: 4210,
      })
    ).toEqual({ amountMinor: 4210, currency: "CAD", ratesDate: "2026-11-27" })
    expect(expenseConvertedAmount(undefined)).toBeNull()
  })
})
