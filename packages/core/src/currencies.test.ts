import { describe, expect, it } from "vitest"

import { currencyPluralName } from "./currencies"

describe("currencyPluralName", () => {
  it("pluralizes currency names for the explanation line", () => {
    expect(currencyPluralName("USD")).toBe("US dollars")
    expect(currencyPluralName("EUR")).toBe("euros")
    expect(currencyPluralName("GBP")).toBe("British pounds")
    expect(currencyPluralName("CAD")).toBe("Canadian dollars")
    expect(currencyPluralName("JPY")).toBe("Japanese yen")
  })

  it("falls back to the code for a code Intl rejects", () => {
    expect(currencyPluralName("US")).toBe("US")
  })
})
