import { describe, expect, it } from "vitest"

import {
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
  })

  it("rounds half up to the currency exponent", () => {
    expect(toMinor("12.345", "USD")).toBe(1235)
    expect(toMinor("12.344", "USD")).toBe(1234)
    expect(toMinor("1500.5", "JPY")).toBe(1501)
    expect(toMinor("1.2345", "KWD")).toBe(1235)
  })

  it("keeps the sign of negative amounts", () => {
    expect(toMinor("-12.345", "USD")).toBe(-1235)
  })

  it("rejects malformed decimals and amounts outside safe integers", () => {
    expect(errorCode(() => toMinor("12,34", "USD"))).toBe("invalid")
    expect(errorCode(() => toMinor("", "USD"))).toBe("invalid")
    expect(errorCode(() => toMinor("-", "USD"))).toBe("invalid")
    expect(errorCode(() => toMinor("9999999999999999", "USD"))).toBe(
      "out_of_range"
    )
  })
})

describe("fromMinor", () => {
  it("renders an exact decimal string at the currency exponent", () => {
    expect(fromMinor(1234, "USD")).toBe("12.34")
    expect(fromMinor(5, "JPY")).toBe("5")
    expect(fromMinor(1234, "KWD")).toBe("1.234")
    expect(fromMinor(-1234, "USD")).toBe("-12.34")
    expect(fromMinor(0, "USD")).toBe("0.00")
  })
})

describe("formatMoney", () => {
  it("formats minor units with the currency's exponent", () => {
    expect(formatMoney(1234, "USD")).toBe("$12.34")
    expect(formatMoney(-1234, "USD")).toBe("-$12.34")
    expect(formatMoney(1500, "JPY")).toBe("¥1,500")
    expect(formatMoney(1234, "KWD").replace(/\u00a0/g, " ")).toBe("KWD 1.234")
  })

  it("accepts a sign display option", () => {
    expect(formatMoney(1234, "USD", { signDisplay: "always" })).toBe("+$12.34")
  })

  it("spells out a dollar currency that is not USD", () => {
    expect(formatMoney(1234, "USD")).toBe("$12.34")
    expect(formatMoney(1234, "CAD")).toBe("CA$12.34")
    expect(formatMoney(1234, "EUR")).toBe("€12.34")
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
