import { describe, expect, it } from "vitest"

import {
  CURRENCY_OPTIONS,
  currencyOption,
  searchCurrencies,
} from "./currencies"

describe("searchCurrencies", () => {
  it("returns every currency for an empty search", () => {
    expect(searchCurrencies("  ")).toEqual(CURRENCY_OPTIONS)
  })

  it("matches a code or a label, whatever the case", () => {
    expect(searchCurrencies("eur").map((option) => option.code)).toEqual([
      "EUR",
    ])
    expect(searchCurrencies("pound").map((option) => option.code)).toEqual([
      "GBP",
      "EGP",
    ])
  })

  it("returns nothing for a currency it does not know", () => {
    expect(searchCurrencies("xyz")).toEqual([])
  })
})

describe("currencyOption", () => {
  it("falls back to the code when the currency is unknown", () => {
    expect(currencyOption("EUR")).toEqual({ code: "EUR", label: "Euro" })
    expect(currencyOption("XYZ")).toEqual({ code: "XYZ", label: "XYZ" })
  })
})
