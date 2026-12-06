import { describe, expect, it } from "vitest"

import {
  formatMoney,
  fromMinor,
  MoneyError,
  minorExponent,
  parseAmount,
  roundHalfUp,
  toMinor,
} from "./money"

describe("toMinor", () => {
  it("parses two-decimal currencies", () => {
    expect(toMinor("12.34", "USD")).toBe(1234)
    expect(toMinor("12", "USD")).toBe(1200)
    expect(toMinor("12.3", "USD")).toBe(1230)
    expect(toMinor(".5", "USD")).toBe(50)
    expect(toMinor("0.005", "USD")).toBe(1)
  })

  it("parses zero-decimal currencies", () => {
    expect(toMinor("500", "JPY")).toBe(500)
    expect(toMinor("500.4", "JPY")).toBe(500)
    expect(toMinor("500.5", "JPY")).toBe(501)
  })

  it("parses three-decimal currencies", () => {
    expect(toMinor("1.234", "KWD")).toBe(1234)
    expect(toMinor("1.2", "BHD")).toBe(1200)
  })

  it("is case-insensitive about the currency", () => {
    expect(toMinor("12.34", " usd ")).toBe(1234)
  })

  it("parses negative amounts", () => {
    expect(toMinor("-12.34", "USD")).toBe(-1234)
  })

  it("rejects non-decimal input", () => {
    expect(() => toMinor("12,34", "USD")).toThrowError(MoneyError)
    expect(() => toMinor("ten", "USD")).toThrowError(MoneyError)
    expect(() => toMinor("", "USD")).toThrowError(MoneyError)
  })

  it("rejects amounts beyond safe integers", () => {
    expect(() => toMinor("999999999999999999", "USD")).toThrowError(/too large/)
  })
})

describe("fromMinor", () => {
  it("renders minor units as decimals", () => {
    expect(fromMinor(1234, "USD")).toBe("12.34")
    expect(fromMinor(5, "USD")).toBe("0.05")
    expect(fromMinor(1234, "JPY")).toBe("1234")
    expect(fromMinor(1234, "KWD")).toBe("1.234")
    expect(fromMinor(-5, "USD")).toBe("-0.05")
  })

  it("rejects unsafe minor units", () => {
    expect(() => fromMinor(1.5, "USD")).toThrowError(MoneyError)
  })
})

describe("formatMoney", () => {
  it("keeps the dollar currencies apart with their own symbol", () => {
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

  it("formats with the currency exponent", () => {
    expect(formatMoney(123456, "USD", { currencyDisplay: "code" })).toBe(
      "USD\u00a01,234.56"
    )
    expect(formatMoney(500, "JPY", { currencyDisplay: "code" })).toBe(
      "JPY\u00a0500"
    )
  })
})

describe("parseAmount", () => {
  it("accepts a positive amount", () => {
    expect(parseAmount("12.40", "USD")).toEqual({ minor: 1240, ok: true })
  })

  it("rejects zero and negative amounts", () => {
    expect(parseAmount("0", "USD").ok).toBe(false)
    expect(parseAmount("-3", "USD").ok).toBe(false)
  })

  it("explains invalid input", () => {
    const result = parseAmount("abc", "USD")
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.message).toContain("12.40")
    }
  })
})

describe("minorExponent", () => {
  it("knows the exceptions", () => {
    expect(minorExponent("JPY")).toBe(0)
    expect(minorExponent("bhd")).toBe(3)
    expect(minorExponent("EUR")).toBe(2)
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
