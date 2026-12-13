import { describe, expect, it } from "vitest"

import {
  CURRENCY_OPTIONS,
  currencyOption,
  currencyPluralName,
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
    expect(currencyOption("EUR")).toEqual({
      code: "EUR",
      label: "Euro",
      plural: "euros",
    })
    expect(currencyOption("XYZ")).toEqual({
      code: "XYZ",
      label: "XYZ",
      plural: "XYZ",
    })
  })
})

describe("currencyPluralName", () => {
  it("pluralizes currency names for the explanation line", () => {
    expect(currencyPluralName("USD")).toBe("US dollars")
    expect(currencyPluralName("EUR")).toBe("euros")
    expect(currencyPluralName("GBP")).toBe("British pounds")
    expect(currencyPluralName("CAD")).toBe("Canadian dollars")
    expect(currencyPluralName("JPY")).toBe("Japanese yen")
    expect(currencyPluralName("CHF")).toBe("Swiss francs")
    expect(currencyPluralName("SEK")).toBe("Swedish kronor")
    expect(currencyPluralName("NOK")).toBe("Norwegian kroner")
    expect(currencyPluralName("TWD")).toBe("New Taiwan dollars")
    expect(currencyPluralName("XXX")).toBe("XXX")
  })

  it("falls back to the code it does not know", () => {
    expect(currencyPluralName("US")).toBe("US")
  })
})
