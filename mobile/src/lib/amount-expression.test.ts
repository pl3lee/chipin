import { describe, expect, it } from "vitest"

import { evaluateAmountExpression } from "./amount-expression"

const amountOf = (expression: string, currency = "USD") => {
  const result = evaluateAmountExpression(expression, currency)
  if (!result.ok) {
    throw new Error(`expected a result, got ${result.error.code}`)
  }
  return result.amountMinor
}

const errorOf = (expression: string, currency = "USD") => {
  const result = evaluateAmountExpression(expression, currency)
  if (result.ok) {
    throw new Error(`expected an error, got ${result.amountMinor}`)
  }
  return result.error.code
}

describe("evaluateAmountExpression", () => {
  it("evaluates arithmetic with the usual precedence", () => {
    expect(amountOf("12.50+8*2")).toBe(2850)
    expect(amountOf("(12.50+8)*2")).toBe(4100)
    expect(amountOf("100/4")).toBe(2500)
    expect(amountOf("10-2.5-2.5")).toBe(500)
    expect(amountOf("2 + 3 * (4 - 1)")).toBe(1100)
  })

  it("accepts unary signs and shorthand decimals", () => {
    expect(amountOf("+12.5")).toBe(1250)
    expect(amountOf(".5*2")).toBe(100)
    expect(amountOf("5.")).toBe(500)
    expect(amountOf("-(-5)")).toBe(500)
  })

  it("does exact decimal math before rounding", () => {
    expect(amountOf("0.1+0.2")).toBe(30)
    expect(amountOf("0.005")).toBe(1)
    expect(amountOf("0.1*3")).toBe(30)
  })

  it("rounds half up to the currency exponent", () => {
    expect(amountOf("12.345")).toBe(1235)
    expect(amountOf("12.344")).toBe(1234)
    expect(amountOf("1500.5", "JPY")).toBe(1501)
    expect(amountOf("1.2345", "KWD")).toBe(1235)
  })

  it("rejects an empty field", () => {
    expect(errorOf("")).toBe("empty")
    expect(errorOf("   ")).toBe("empty")
  })

  it("rejects syntax errors", () => {
    expect(errorOf("12+")).toBe("syntax")
    expect(errorOf("(12+1")).toBe("syntax")
    expect(errorOf("12 34")).toBe("syntax")
    expect(errorOf("()")).toBe("syntax")
  })

  it("rejects characters that are not part of an amount", () => {
    expect(errorOf("12,50")).toBe("invalid_character")
    expect(errorOf("12abc")).toBe("invalid_character")
    expect(errorOf("2^3")).toBe("invalid_character")
  })

  it("rejects division by zero", () => {
    expect(errorOf("10/0")).toBe("divide_by_zero")
    expect(errorOf("10/(2-2)")).toBe("divide_by_zero")
  })

  it("rejects amounts that are zero or negative", () => {
    expect(errorOf("0")).toBe("not_positive")
    expect(errorOf("5-8")).toBe("not_positive")
    expect(errorOf("0.004")).toBe("not_positive")
    expect(errorOf("10/-4")).toBe("not_positive")
  })

  it("normalizes the sign of a quotient", () => {
    expect(amountOf("-10/-4")).toBe(250)
    expect(amountOf("(-10)/-4")).toBe(250)
  })

  it("rejects amounts beyond a safe integer", () => {
    expect(errorOf("9999999999999999")).toBe("too_large")
  })
})
