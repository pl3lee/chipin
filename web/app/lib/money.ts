// ISO 4217 minor-unit exponents. The API owns the same table in
// internal/domain/money, so the two sides must agree.
const CURRENCY_MINOR_EXPONENTS: Readonly<Record<string, number>> = {
  BHD: 3,
  JOD: 3,
  JPY: 0,
  KWD: 3,
  OMR: 3,
  TND: 3,
}

export const DEFAULT_MINOR_EXPONENT = 2
export const DEFAULT_CURRENCY = "USD"

export type MoneyErrorCode = "invalid" | "out_of_range"

export class MoneyError extends Error {
  readonly code: MoneyErrorCode

  constructor(code: MoneyErrorCode, message: string) {
    super(message)
    this.name = "MoneyError"
    this.code = code
  }
}

export const normalizeCurrency = (currency: string) =>
  currency.trim().toUpperCase()

export const minorExponent = (currency: string) =>
  CURRENCY_MINOR_EXPONENTS[normalizeCurrency(currency)] ??
  DEFAULT_MINOR_EXPONENT

const DECIMAL_PATTERN = /^-?(?:\d+(?:\.\d*)?|\.\d+)$/

const scaleFor = (currency: string) => 10n ** BigInt(minorExponent(currency))

export const roundHalfUp = (numerator: bigint, denominator: bigint) => {
  const sign = numerator < 0n ? -1n : 1n
  const magnitude = numerator < 0n ? -numerator : numerator
  const rounded = (magnitude * 2n + denominator) / (denominator * 2n)
  return sign * rounded
}

export const toMinor = (value: string, currency: string): number => {
  const normalized = value.trim()
  if (!DECIMAL_PATTERN.test(normalized)) {
    throw new MoneyError("invalid", `"${value}" is not a decimal amount.`)
  }

  const negative = normalized.startsWith("-")
  const unsigned = negative ? normalized.slice(1) : normalized
  const [wholePart = "0", fractionPart = ""] = unsigned.split(".")
  const digits = BigInt(`${wholePart || "0"}${fractionPart}`)
  const denominator = 10n ** BigInt(fractionPart.length)
  const scaled = digits * scaleFor(currency)

  const minor = roundHalfUp(negative ? -scaled : scaled, denominator)
  if (
    minor > BigInt(Number.MAX_SAFE_INTEGER) ||
    minor < BigInt(Number.MIN_SAFE_INTEGER)
  ) {
    throw new MoneyError("out_of_range", "That amount is too large.")
  }

  return Number(minor)
}

export const fromMinor = (amountMinor: number, currency: string): string => {
  if (!Number.isSafeInteger(amountMinor)) {
    throw new MoneyError("invalid", "Minor units must be a safe integer.")
  }

  const exponent = minorExponent(currency)
  const sign = amountMinor < 0 ? "-" : ""
  const digits = String(Math.abs(amountMinor)).padStart(exponent + 1, "0")
  if (exponent === 0) {
    return `${sign}${digits}`
  }

  const whole = digits.slice(0, -exponent)
  const fraction = digits.slice(-exponent)
  return `${sign}${whole}.${fraction}`
}

export type FormatMoneyOptions = {
  currencyDisplay?: Intl.NumberFormatOptions["currencyDisplay"]
  locale?: string
  signDisplay?: Intl.NumberFormatOptions["signDisplay"]
}

const NARROW_DOLLAR = "$"

// Intl gives every dollar currency the narrow symbol "$", so a converted CAD
// amount would read as USD; those currencies use their full symbol (CA$, A$)
// while everything else keeps the narrow one (€, £, ฿).
const defaultCurrencyDisplay = (
  currencyCode: string,
  locale: string
): Intl.NumberFormatOptions["currencyDisplay"] => {
  if (currencyCode === DEFAULT_CURRENCY) {
    return "narrowSymbol"
  }

  const narrow = new Intl.NumberFormat(locale, {
    currency: currencyCode,
    currencyDisplay: "narrowSymbol",
    style: "currency",
  })
    .formatToParts(0)
    .find((part) => part.type === "currency")?.value

  return narrow === NARROW_DOLLAR ? "symbol" : "narrowSymbol"
}

export const formatMoney = (
  amountMinor: number,
  currency: string,
  options: FormatMoneyOptions = {}
): string => {
  const exponent = minorExponent(currency)
  const currencyCode = normalizeCurrency(currency)
  const locale = options.locale ?? "en-US"

  return new Intl.NumberFormat(locale, {
    currency: currencyCode,
    currencyDisplay:
      options.currencyDisplay ?? defaultCurrencyDisplay(currencyCode, locale),
    maximumFractionDigits: exponent,
    minimumFractionDigits: exponent,
    signDisplay: options.signDisplay ?? "auto",
    style: "currency",
  }).format(amountMinor / 10 ** exponent)
}
