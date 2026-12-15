import { describe, expect, it } from "vitest"

import {
  currencySymbol,
  formatApproximateMoney,
  formatMoney,
  fromMinor,
  MoneyError,
  minorExponent,
  roundHalfUp,
  toMinor,
} from "./money"

const errorCode = (run: () => unknown) => {
  try {
    run()
    return null
  } catch (error) {
    return error instanceof MoneyError ? error.code : "not_money_error"
  }
}

describe("minorExponent", () => {
  it("uses the ISO 4217 exponent table", () => {
    expect(minorExponent("JPY")).toBe(0)
    expect(minorExponent("KWD")).toBe(3)
    expect(minorExponent("BHD")).toBe(3)
    expect(minorExponent("JOD")).toBe(3)
    expect(minorExponent("OMR")).toBe(3)
    expect(minorExponent("TND")).toBe(3)
    expect(minorExponent("USD")).toBe(2)
    expect(minorExponent("eur")).toBe(2)
    expect(minorExponent("ZZZ")).toBe(2)
  })
})

describe("toMinor", () => {
  it("converts decimal strings with the currency exponent", () => {
    expect(toMinor("12.34", "USD")).toBe(1234)
    expect(toMinor("12", "USD")).toBe(1200)
    expect(toMinor("12.3", "USD")).toBe(1230)
    expect(toMinor("0.01", "USD")).toBe(1)
    expect(toMinor("1500", "JPY")).toBe(1500)
    expect(toMinor("1.234", "KWD")).toBe(1234)
    expect(toMinor(".5", "USD")).toBe(50)
    expect(toMinor("0.005", "USD")).toBe(1)
  })

  it("parses zero-decimal currencies", () => {
    expect(toMinor("500", "JPY")).toBe(500)
    expect(toMinor("500.4", "JPY")).toBe(500)
    expect(toMinor("500.5", "JPY")).toBe(501)
  })

  it("parses three-decimal currencies", () => {
    expect(toMinor("1.2", "BHD")).toBe(1200)
  })

  it("rounds half up to the currency exponent", () => {
    expect(toMinor("12.345", "USD")).toBe(1235)
    expect(toMinor("12.344", "USD")).toBe(1234)
    expect(toMinor("1500.5", "JPY")).toBe(1501)
    expect(toMinor("1.2345", "KWD")).toBe(1235)
  })

  it("is case-insensitive about the currency", () => {
    expect(toMinor("12.34", " usd ")).toBe(1234)
  })

  it("keeps the sign of negative amounts", () => {
    expect(toMinor("-12.34", "USD")).toBe(-1234)
    expect(toMinor("-12.345", "USD")).toBe(-1235)
  })

  it("rejects non-decimal input", () => {
    expect(() => toMinor("12,34", "USD")).toThrowError(MoneyError)
    expect(() => toMinor("ten", "USD")).toThrowError(MoneyError)
    expect(() => toMinor("", "USD")).toThrowError(MoneyError)
    expect(errorCode(() => toMinor("12,34", "USD"))).toBe("invalid")
    expect(errorCode(() => toMinor("", "USD"))).toBe("invalid")
    expect(errorCode(() => toMinor("-", "USD"))).toBe("invalid")
  })

  it("rejects amounts beyond safe integers", () => {
    expect(() => toMinor("999999999999999999", "USD")).toThrowError(/too large/)
    expect(errorCode(() => toMinor("9999999999999999", "USD"))).toBe(
      "out_of_range"
    )
  })
})

describe("fromMinor", () => {
  it("renders minor units as decimals", () => {
    expect(fromMinor(1234, "USD")).toBe("12.34")
    expect(fromMinor(5, "USD")).toBe("0.05")
    expect(fromMinor(5, "JPY")).toBe("5")
    expect(fromMinor(1234, "JPY")).toBe("1234")
    expect(fromMinor(1234, "KWD")).toBe("1.234")
    expect(fromMinor(-5, "USD")).toBe("-0.05")
    expect(fromMinor(-1234, "USD")).toBe("-12.34")
    expect(fromMinor(0, "USD")).toBe("0.00")
  })

  it("rejects unsafe minor units", () => {
    expect(() => fromMinor(1.5, "USD")).toThrowError(MoneyError)
  })
})

describe("formatMoney", () => {
  it("formats minor units with the currency's exponent", () => {
    expect(formatMoney(1234, "USD")).toBe("$12.34")
    expect(formatMoney(-1234, "USD")).toBe("-$12.34")
    expect(formatMoney(1500, "JPY")).toBe("¥1,500")
    expect(formatMoney(1234, "KWD").replace(/\u00a0/g, " ")).toBe("KWD 1.234")
    expect(formatMoney(123456, "USD", { currencyDisplay: "code" })).toBe(
      "USD\u00a01,234.56"
    )
    expect(formatMoney(500, "JPY", { currencyDisplay: "code" })).toBe(
      "JPY\u00a0500"
    )
  })

  it("accepts a sign display option", () => {
    expect(formatMoney(1234, "USD", { signDisplay: "always" })).toBe("+$12.34")
  })

  it("spells out a dollar currency that is not USD", () => {
    expect(formatMoney(12345, "USD")).toBe("$123.45")
    expect(formatMoney(12345, "CAD")).toBe("CA$123.45")
    expect(formatMoney(12345, "EUR")).toBe("€123.45")
  })

  it("formats without formatToParts", () => {
    const prototype: Partial<Intl.NumberFormat> = Intl.NumberFormat.prototype
    const formatToParts = prototype.formatToParts
    delete prototype.formatToParts
    try {
      expect(formatMoney(12345, "AUD")).toBe("A$123.45")
      expect(formatMoney(12345, "GBP")).toBe("£123.45")
    } finally {
      prototype.formatToParts = formatToParts
    }
  })

  it("draws a baht amount with its symbol without narrowSymbol data", () => {
    const Original = Intl.NumberFormat
    class CodeOnly extends Original {
      constructor(
        locale?: Intl.LocalesArgument,
        options?: Intl.NumberFormatOptions
      ) {
        super(
          locale,
          options?.style === "currency"
            ? { ...options, currencyDisplay: "code" }
            : options
        )
      }
    }
    Intl.NumberFormat = CodeOnly as typeof Intl.NumberFormat
    try {
      expect(formatMoney(60000, "THB")).toBe("฿600.00")
      expect(formatMoney(123456, "THB")).toBe("฿1,234.56")
      expect(formatMoney(-60000, "THB")).toBe("-฿600.00")
      expect(formatMoney(60000, "THB", { signDisplay: "always" })).toBe(
        "+฿600.00"
      )
    } finally {
      Intl.NumberFormat = Original
    }
  })

  it("keeps the minus on an approximate amount without adding a plus", () => {
    expect(formatApproximateMoney(-46065, "USD")).toBe("≈ -$460.65")
    expect(formatApproximateMoney(46065, "USD")).toBe("≈ $460.65")
    expect(formatApproximateMoney(60000, "THB")).toBe("≈ ฿600.00")
    expect(formatApproximateMoney(0, "USD")).toBe("≈ $0.00")
  })
})

describe("currencySymbol", () => {
  it("names the symbol the amount is drawn with", () => {
    expect(currencySymbol("USD")).toBe("$")
    expect(currencySymbol("usd")).toBe("$")
    expect(currencySymbol("EUR")).toBe("€")
    expect(currencySymbol("CAD")).toBe("CA$")
    expect(currencySymbol("THB")).toBe("฿")
  })
})

describe("roundHalfUp", () => {
  it("rounds half away from zero", () => {
    expect(roundHalfUp(1n, 2n)).toBe(1n)
    expect(roundHalfUp(-1n, 2n)).toBe(-1n)
    expect(roundHalfUp(3n, 2n)).toBe(2n)
    expect(roundHalfUp(-3n, 2n)).toBe(-2n)
    expect(roundHalfUp(1n, 3n)).toBe(0n)
  })
})
