import { CURRENCY_OPTIONS } from "./currencies"
import {
  formatMoney,
  minorExponent,
  normalizeCurrency,
  roundHalfUp,
} from "./money"

export type RateConversionInput = {
  amountMinor: number
  currency: string
  rate: string
  targetCurrency: string
}

export type RateHintTargetInput = {
  groupCurrency: string | null
  hasGroup: boolean
  myCurrency: string | null
}

type Decimal = {
  denominator: bigint
  numerator: bigint
}

const DECIMAL_PATTERN = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/

const CURRENCY_CODES: ReadonlySet<string> = new Set(
  CURRENCY_OPTIONS.map((option) => option.code)
)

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

const knownCurrency = (code: string | null): string | null => {
  if (code === null) {
    return null
  }

  const normalized = normalizeCurrency(code)
  return CURRENCY_CODES.has(normalized) ? normalized : null
}

export const rateHintTarget = ({
  groupCurrency,
  hasGroup,
  myCurrency,
}: RateHintTargetInput): string | null =>
  knownCurrency(hasGroup ? groupCurrency : myCurrency)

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
  const converted = roundHalfUp(numerator, denominator)

  if (
    converted > BigInt(Number.MAX_SAFE_INTEGER) ||
    converted < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    return null
  }

  return Number(converted)
}

export const rateHintAmount = (input: RateConversionInput): number | null => {
  const converted = convertMinorUnits(input)
  return converted === null || converted <= 0 ? null : converted
}

export const rateHintSwitchLabel = (
  convertedMinor: number,
  targetCurrency: string
): string =>
  `Use ${formatMoney(convertedMinor, targetCurrency)} in ${targetCurrency}`

export const leftOutCurrenciesNote = (
  codes: readonly string[] | null | undefined
): string | null =>
  codes && codes.length > 0
    ? `Leaves out amounts in ${codes.join(", ")}: no exchange rate.`
    : null
