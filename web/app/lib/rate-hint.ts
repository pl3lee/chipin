import { minorExponent } from "~/lib/money"

export type RateConversionInput = {
  amountMinor: number
  currency: string
  rate: string
  targetCurrency: string
}

type Decimal = {
  denominator: bigint
  numerator: bigint
}

const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/

const parseDecimal = (value: string): Decimal | null => {
  const match = DECIMAL_PATTERN.exec(value.trim())
  if (!match) {
    return null
  }

  const [, sign = "", whole = "", fraction = "", exponent = "0"] = match
  const digits = `${whole}${fraction}`
  if (digits === "") {
    return null
  }

  const power = Number.parseInt(exponent, 10) - fraction.length
  if (!Number.isSafeInteger(power)) {
    return null
  }

  const magnitude = BigInt(digits)
  const numerator = sign === "-" ? -magnitude : magnitude

  return power >= 0
    ? { denominator: 1n, numerator: numerator * 10n ** BigInt(power) }
    : { denominator: 10n ** BigInt(-power), numerator }
}

const roundHalfAwayFromZero = (
  numerator: bigint,
  denominator: bigint
): bigint => {
  const sign = numerator < 0n ? -1n : 1n
  const magnitude = numerator < 0n ? -numerator : numerator
  const rounded = (magnitude * 2n + denominator) / (denominator * 2n)
  return sign * rounded
}

export const convertMinorUnits = ({
  amountMinor,
  currency,
  rate,
  targetCurrency,
}: RateConversionInput): number | null => {
  if (!Number.isSafeInteger(amountMinor)) {
    return null
  }

  const parsed = parseDecimal(rate)
  if (parsed === null || parsed.numerator <= 0n) {
    return null
  }

  const numerator =
    BigInt(amountMinor) *
    parsed.numerator *
    10n ** BigInt(minorExponent(targetCurrency))
  const denominator =
    parsed.denominator * 10n ** BigInt(minorExponent(currency))
  const converted = roundHalfAwayFromZero(numerator, denominator)

  if (
    converted > BigInt(Number.MAX_SAFE_INTEGER) ||
    converted < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    return null
  }

  return Number(converted)
}
