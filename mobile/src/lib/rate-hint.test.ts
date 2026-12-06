import { describe, expect, it } from "vitest"

import { convertMinorUnits } from "./rate-hint"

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
