import { minorExponent } from "./money"

export type AmountExpressionErrorCode =
  | "divide_by_zero"
  | "empty"
  | "invalid_character"
  | "not_positive"
  | "syntax"
  | "too_large"

export type AmountExpressionError = {
  code: AmountExpressionErrorCode
  message: string
}

export type AmountExpressionResult =
  | { ok: true; amountMinor: number }
  | { ok: false; error: AmountExpressionError }

type Fraction = {
  denominator: bigint
  numerator: bigint
}

type ParseOutcome =
  | { ok: true; value: Fraction }
  | { ok: false; error: AmountExpressionError }

const fail = (
  code: AmountExpressionErrorCode,
  message: string
): ParseOutcome => ({ ok: false, error: { code, message } })

const add = (left: Fraction, right: Fraction): Fraction => ({
  denominator: left.denominator * right.denominator,
  numerator:
    left.numerator * right.denominator + right.numerator * left.denominator,
})

const subtract = (left: Fraction, right: Fraction): Fraction => ({
  denominator: left.denominator * right.denominator,
  numerator:
    left.numerator * right.denominator - right.numerator * left.denominator,
})

const multiply = (left: Fraction, right: Fraction): Fraction => ({
  denominator: left.denominator * right.denominator,
  numerator: left.numerator * right.numerator,
})

const divide = (left: Fraction, right: Fraction): ParseOutcome => {
  if (right.numerator === 0n) {
    return fail("divide_by_zero", "Can't divide by zero.")
  }

  const numerator = left.numerator * right.denominator
  const denominator = left.denominator * right.numerator
  if (denominator < 0n) {
    return {
      ok: true,
      value: { denominator: -denominator, numerator: -numerator },
    }
  }

  return { ok: true, value: { denominator, numerator } }
}

class ExpressionParser {
  private index = 0

  constructor(private readonly input: string) {}

  parse(): ParseOutcome {
    const expression = this.parseExpression()
    if (!expression.ok) {
      return expression
    }

    this.skipWhitespace()
    if (this.index < this.input.length) {
      return this.unexpected()
    }

    return expression
  }

  private peek() {
    return this.input[this.index] ?? ""
  }

  private skipWhitespace() {
    while (/\s/.test(this.peek())) {
      this.index += 1
    }
  }

  private unexpected(): ParseOutcome {
    const character = this.peek()
    if (character === "") {
      return fail("syntax", "That amount is unfinished.")
    }

    if (!/[0-9+\-*/().\s]/.test(character)) {
      return fail(
        "invalid_character",
        `"${character}" is not part of an amount.`
      )
    }

    return fail("syntax", "That amount doesn't add up.")
  }

  private parseExpression(): ParseOutcome {
    let left = this.parseTerm()
    if (!left.ok) {
      return left
    }

    for (;;) {
      this.skipWhitespace()
      const operator = this.peek()
      if (operator !== "+" && operator !== "-") {
        return left
      }

      this.index += 1
      const right = this.parseTerm()
      if (!right.ok) {
        return right
      }

      left = {
        ok: true,
        value:
          operator === "+"
            ? add(left.value, right.value)
            : subtract(left.value, right.value),
      }
    }
  }

  private parseTerm(): ParseOutcome {
    let left = this.parseFactor()
    if (!left.ok) {
      return left
    }

    for (;;) {
      this.skipWhitespace()
      const operator = this.peek()
      if (operator !== "*" && operator !== "/") {
        return left
      }

      this.index += 1
      const right = this.parseFactor()
      if (!right.ok) {
        return right
      }

      if (operator === "*") {
        left = { ok: true, value: multiply(left.value, right.value) }
      } else {
        left = divide(left.value, right.value)
        if (!left.ok) {
          return left
        }
      }
    }
  }

  private parseFactor(): ParseOutcome {
    this.skipWhitespace()
    const character = this.peek()

    if (character === "+") {
      this.index += 1
      return this.parseFactor()
    }

    if (character === "-") {
      this.index += 1
      const value = this.parseFactor()
      if (!value.ok) {
        return value
      }
      return {
        ok: true,
        value: {
          denominator: value.value.denominator,
          numerator: -value.value.numerator,
        },
      }
    }

    if (character === "(") {
      this.index += 1
      const value = this.parseExpression()
      if (!value.ok) {
        return value
      }

      this.skipWhitespace()
      if (this.peek() !== ")") {
        return fail("syntax", "That amount is missing a closing bracket.")
      }
      this.index += 1
      return value
    }

    if (/[0-9.]/.test(character)) {
      return this.parseNumber()
    }

    return this.unexpected()
  }

  private parseNumber(): ParseOutcome {
    const start = this.index
    let sawDigit = false

    while (/[0-9]/.test(this.peek())) {
      this.index += 1
      sawDigit = true
    }

    if (this.peek() === ".") {
      this.index += 1
      while (/[0-9]/.test(this.peek())) {
        this.index += 1
        sawDigit = true
      }
    }

    if (!sawDigit) {
      return fail("syntax", "That amount doesn't add up.")
    }

    const text = this.input.slice(start, this.index)
    const [wholePart = "0", fractionPart = ""] = text.split(".")
    const digits = BigInt(`${wholePart || "0"}${fractionPart}`)

    return {
      ok: true,
      value: {
        denominator: 10n ** BigInt(fractionPart.length),
        numerator: digits,
      },
    }
  }
}

const toCurrencyMinor = (
  value: Fraction,
  currency: string
): AmountExpressionResult => {
  if (value.numerator <= 0n) {
    return {
      ok: false,
      error: {
        code: "not_positive",
        message: "Amount must be more than zero.",
      },
    }
  }

  const scale = 10n ** BigInt(minorExponent(currency))
  const scaled = value.numerator * scale
  const rounded = (scaled * 2n + value.denominator) / (value.denominator * 2n)

  if (rounded <= 0n) {
    return {
      ok: false,
      error: {
        code: "not_positive",
        message: "Amount must be more than zero.",
      },
    }
  }

  if (rounded > BigInt(Number.MAX_SAFE_INTEGER)) {
    return {
      ok: false,
      error: { code: "too_large", message: "That amount is too large." },
    }
  }

  return { ok: true, amountMinor: Number(rounded) }
}

export const evaluateAmountExpression = (
  input: string,
  currency: string
): AmountExpressionResult => {
  if (input.trim() === "") {
    return {
      ok: false,
      error: { code: "empty", message: "Enter an amount." },
    }
  }

  const parsed = new ExpressionParser(input).parse()
  if (!parsed.ok) {
    return parsed
  }

  return toCurrencyMinor(parsed.value, currency)
}
