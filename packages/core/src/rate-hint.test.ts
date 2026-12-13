import { describe, expect, it } from "vitest"

import {
  convertMinorUnits,
  leftOutCurrenciesNote,
  rateHintAmount,
  rateHintSwitchLabel,
  rateHintTarget,
} from "./rate-hint"

describe("rateHintTarget", () => {
  it("uses my currency for a direct expense", () => {
    expect(
      rateHintTarget({
        groupCurrency: null,
        hasGroup: false,
        myCurrency: "USD",
      })
    ).toBe("USD")
  })

  it("uses the group's currency for a group expense", () => {
    expect(
      rateHintTarget({
        groupCurrency: "EUR",
        hasGroup: true,
        myCurrency: "USD",
      })
    ).toBe("EUR")
  })

  it("shows nothing when the group's currency is unknown", () => {
    expect(
      rateHintTarget({ groupCurrency: null, hasGroup: true, myCurrency: "USD" })
    ).toBeNull()
    expect(
      rateHintTarget({
        groupCurrency: "ZZZ",
        hasGroup: true,
        myCurrency: "USD",
      })
    ).toBeNull()
  })

  it("shows nothing when my currency is missing or unknown", () => {
    expect(
      rateHintTarget({ groupCurrency: null, hasGroup: false, myCurrency: null })
    ).toBeNull()
    expect(
      rateHintTarget({
        groupCurrency: "EUR",
        hasGroup: false,
        myCurrency: "ZZZ",
      })
    ).toBeNull()
  })

  it("normalizes the code it picks", () => {
    expect(
      rateHintTarget({
        groupCurrency: null,
        hasGroup: false,
        myCurrency: " eur ",
      })
    ).toBe("EUR")
  })
})

describe("convertMinorUnits", () => {
  it("converts with a four-decimal rate", () => {
    expect(
      convertMinorUnits({
        amountMinor: 8000,
        currency: "USD",
        rate: "1.3550",
        targetCurrency: "CAD",
      })
    ).toBe(10840)
  })

  it("converts into a zero-decimal currency", () => {
    expect(
      convertMinorUnits({
        amountMinor: 10000,
        currency: "USD",
        rate: "162.5",
        targetCurrency: "JPY",
      })
    ).toBe(16250)
  })

  it("converts out of a zero-decimal currency", () => {
    expect(
      convertMinorUnits({
        amountMinor: 16250,
        currency: "JPY",
        rate: "0.006153846",
        targetCurrency: "USD",
      })
    ).toBe(10000)
  })

  it("converts between two three-decimal currencies", () => {
    expect(
      convertMinorUnits({
        amountMinor: 1000,
        currency: "KWD",
        rate: "0.25",
        targetCurrency: "USD",
      })
    ).toBe(25)
  })

  it("keeps a rate with many decimals exact", () => {
    expect(
      convertMinorUnits({
        amountMinor: 1_000_000,
        currency: "USD",
        rate: "0.9213456789012345678",
        targetCurrency: "EUR",
      })
    ).toBe(921_346)
  })

  it("reads a rate in exponent notation", () => {
    expect(
      convertMinorUnits({
        amountMinor: 8000,
        currency: "USD",
        rate: "1.355e0",
        targetCurrency: "CAD",
      })
    ).toBe(10840)
  })

  it("rounds half away from zero", () => {
    expect(
      convertMinorUnits({
        amountMinor: 100,
        currency: "USD",
        rate: "1.005",
        targetCurrency: "CAD",
      })
    ).toBe(101)
    expect(
      convertMinorUnits({
        amountMinor: -100,
        currency: "USD",
        rate: "1.005",
        targetCurrency: "CAD",
      })
    ).toBe(-101)
  })

  it("returns nothing for a rate it cannot use", () => {
    expect(
      convertMinorUnits({
        amountMinor: 100,
        currency: "USD",
        rate: "",
        targetCurrency: "CAD",
      })
    ).toBeNull()
    expect(
      convertMinorUnits({
        amountMinor: 100,
        currency: "USD",
        rate: "0",
        targetCurrency: "CAD",
      })
    ).toBeNull()
    expect(
      convertMinorUnits({
        amountMinor: 100,
        currency: "USD",
        rate: "1,25",
        targetCurrency: "CAD",
      })
    ).toBeNull()
  })
})

describe("rateHintAmount", () => {
  it("hides an amount that converts to nothing", () => {
    expect(
      rateHintAmount({
        amountMinor: 1,
        currency: "VND",
        rate: "0.00004",
        targetCurrency: "USD",
      })
    ).toBeNull()
  })

  it("hides a negative amount", () => {
    expect(
      rateHintAmount({
        amountMinor: -8000,
        currency: "USD",
        rate: "1.3550",
        targetCurrency: "CAD",
      })
    ).toBeNull()
  })

  it("returns a positive converted amount", () => {
    expect(
      rateHintAmount({
        amountMinor: 8000,
        currency: "USD",
        rate: "1.3550",
        targetCurrency: "CAD",
      })
    ).toBe(10840)
  })
})

describe("rateHintSwitchLabel", () => {
  it("names the currency the tap switches to", () => {
    expect(rateHintSwitchLabel(938, "USD")).toBe("Use $9.38 in USD")
  })
})

describe("leftOutCurrenciesNote", () => {
  it("is null when nothing was left out", () => {
    expect(leftOutCurrenciesNote(null)).toBeNull()
    expect(leftOutCurrenciesNote(undefined)).toBeNull()
    expect(leftOutCurrenciesNote([])).toBeNull()
  })

  it("lists the currencies left out", () => {
    expect(leftOutCurrenciesNote(["JPY", "XYZ"])).toBe(
      "Leaves out amounts in JPY, XYZ: no exchange rate."
    )
  })
})
