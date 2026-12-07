import { describe, expect, it } from "vitest"

import {
  conversionRatesSentence,
  conversionScopeParams,
  conversionScopeTitle,
  conversionTitle,
  convertedAtRates,
  convertedOnLabel,
  expenseConvertedAmount,
  holdsConvertibleBalance,
  ratesDateLabel,
  toConvertedAmount,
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
  it("names the target currency in the row and the preview", () => {
    expect(conversionTitle("CAD")).toBe("Converted to CAD")
    expect(conversionRatesSentence("CAD", "2026-11-27")).toBe(
      "Rates of 27 Nov 2026. Balances in other currencies become CAD."
    )
  })

  it("titles the dialog by scope", () => {
    expect(conversionScopeTitle({ groupId: "g1", name: "Lisbon trip" })).toBe(
      "Convert balances"
    )
    expect(conversionScopeTitle({ name: "Alex Chen", personId: "p1" })).toBe(
      "Convert direct balance"
    )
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

describe("holdsConvertibleBalance", () => {
  const line = (balances: { amount_minor: number; currency: string }[]) => ({
    balances,
  })

  it("offers the action when a balance sits outside the target currency", () => {
    expect(
      holdsConvertibleBalance(
        [line([{ amount_minor: 14773, currency: "EUR" }])],
        "USD"
      )
    ).toBe(true)
  })

  it("hides it when every balance is already in the target", () => {
    expect(
      holdsConvertibleBalance(
        [line([{ amount_minor: 14773, currency: "USD" }])],
        "USD"
      )
    ).toBe(false)
    expect(holdsConvertibleBalance([], "USD")).toBe(false)
    expect(holdsConvertibleBalance(null, "USD")).toBe(false)
  })

  it("offers it even when the foreign currency cancels out across people", () => {
    expect(
      holdsConvertibleBalance(
        [
          line([
            { amount_minor: 5000, currency: "EUR" },
            { amount_minor: 2000, currency: "USD" },
          ]),
          line([{ amount_minor: -5000, currency: "EUR" }]),
        ],
        "USD"
      )
    ).toBe(true)
  })

  it("ignores zero balances", () => {
    expect(
      holdsConvertibleBalance(
        [
          line([{ amount_minor: 0, currency: "EUR" }]),
          line([{ amount_minor: 0, currency: "USD" }]),
        ],
        "USD"
      )
    ).toBe(false)
  })
})

describe("converted amounts", () => {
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
