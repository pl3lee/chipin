import { describe, expect, it } from "vitest"

import { localeCurrency, regionCurrency } from "./locale-currency"

describe("regionCurrency", () => {
  it("reads the region of a country that uses one currency", () => {
    expect(regionCurrency("US")).toBe("USD")
    expect(regionCurrency("CH")).toBe("CHF")
    expect(regionCurrency("ZA")).toBe("ZAR")
  })

  it("answers the euro for every country that shares it", () => {
    for (const region of ["DE", "FR", "IE", "PT", "HR"]) {
      expect(regionCurrency(region)).toBe("EUR")
    }
  })

  it("ignores a region ChipIn has no currency for", () => {
    expect(regionCurrency("XX")).toBeNull()
    expect(regionCurrency("")).toBeNull()
  })

  it("moves Bulgaria to the euro on 1 January 2026", () => {
    expect(regionCurrency("BG", new Date("2025-12-31T23:59:59Z"))).toBe("BGN")
    expect(regionCurrency("bg", new Date("2026-01-01T00:00:00Z"))).toBe("EUR")
    expect(regionCurrency("BG", new Date("2030-06-01T00:00:00Z"))).toBe("EUR")
  })
})

describe("localeCurrency", () => {
  it("reads the region out of a plain locale", () => {
    expect(localeCurrency("en-US")).toBe("USD")
    expect(localeCurrency("fr-CA")).toBe("CAD")
    expect(localeCurrency("en-GB")).toBe("GBP")
  })

  it("skips the language and script subtags", () => {
    expect(localeCurrency("en-Latn-US")).toBe("USD")
    expect(localeCurrency("zh-Hant-HK")).toBe("HKD")
  })

  it("answers nothing for a region whose currency ChipIn does not offer", () => {
    // Serbia uses the dinar, which is not on ChipIn's list.
    expect(localeCurrency("sr-Latn-RS")).toBeNull()
  })

  it("accepts an underscore separator like a platform reports", () => {
    expect(localeCurrency("pt_BR")).toBe("BRL")
  })

  it("reads Bulgaria's currency on the day it is asked", () => {
    expect(localeCurrency("bg-BG", new Date("2025-06-01T00:00:00Z"))).toBe(
      "BGN"
    )
    expect(localeCurrency("bg-BG", new Date("2026-06-01T00:00:00Z"))).toBe(
      "EUR"
    )
  })

  it("follows a region that is not the first country of the language", () => {
    expect(localeCurrency("en-AU")).toBe("AUD")
    expect(localeCurrency("es-MX")).toBe("MXN")
  })

  it("answers nothing for a locale with no region ChipIn knows", () => {
    expect(localeCurrency("en")).toBeNull()
    expect(localeCurrency("")).toBeNull()
    expect(localeCurrency("xx-XX")).toBeNull()
  })
})
