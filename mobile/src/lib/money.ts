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

type CurrencyDisplay = "narrowSymbol" | "symbol"

type CurrencyDisplayOption = NonNullable<
  Intl.NumberFormatOptions["currencyDisplay"]
>

type SignDisplayOption = NonNullable<Intl.NumberFormatOptions["signDisplay"]>

type CurrencyFormatterKey = {
  currencyCode: string
  currencyDisplay: CurrencyDisplayOption
  exponent: number
  locale: string
  signDisplay: SignDisplayOption
}

const formatterKey = (key: CurrencyFormatterKey): string =>
  [
    key.locale,
    key.currencyCode,
    key.currencyDisplay,
    key.signDisplay,
    key.exponent,
  ].join("\u0000")

const currencyFormatters = new Map<string, Intl.NumberFormat>()

const currencyFormatter = (key: CurrencyFormatterKey): Intl.NumberFormat => {
  const id = formatterKey(key)
  const cached = currencyFormatters.get(id)
  if (cached) {
    return cached
  }

  const formatter = new Intl.NumberFormat(key.locale, {
    currency: key.currencyCode,
    currencyDisplay: key.currencyDisplay,
    maximumFractionDigits: key.exponent,
    minimumFractionDigits: key.exponent,
    signDisplay: key.signDisplay,
    style: "currency",
  })
  currencyFormatters.set(id, formatter)

  return formatter
}

const displayCache = new Map<string, CurrencyDisplay>()

// Hermes on iOS has no Intl.NumberFormat.prototype.formatToParts.
const currencyPart = (currencyCode: string, display: CurrencyDisplay) =>
  currencyFormatter({
    currencyCode,
    currencyDisplay: display,
    exponent: 0,
    locale: "en-US",
    signDisplay: "auto",
  })
    .format(0)
    .replace(/[\d\s]/gu, "")

// Dollar currencies other than the US one share the narrow "$", which is
// ambiguous next to an amount in USD, so they use their "CA$"-style symbol.
const defaultCurrencyDisplay = (currencyCode: string): CurrencyDisplay => {
  const cached = displayCache.get(currencyCode)
  if (cached) {
    return cached
  }

  const display =
    currencyCode !== DEFAULT_CURRENCY &&
    currencyPart(currencyCode, "narrowSymbol") ===
      currencyPart(DEFAULT_CURRENCY, "narrowSymbol")
      ? "symbol"
      : "narrowSymbol"
  displayCache.set(currencyCode, display)

  return display
}

export const formatMoney = (
  amountMinor: number,
  currency: string,
  options: FormatMoneyOptions = {}
): string => {
  const exponent = minorExponent(currency)
  const currencyCode = normalizeCurrency(currency)

  return currencyFormatter({
    currencyCode,
    currencyDisplay:
      options.currencyDisplay ?? defaultCurrencyDisplay(currencyCode),
    exponent,
    locale: options.locale ?? "en-US",
    signDisplay: options.signDisplay ?? "auto",
  }).format(amountMinor / 10 ** exponent)
}

export type ParsedAmount =
  | { ok: true; minor: number }
  | { ok: false; message: string }

export const parseAmount = (value: string, currency: string): ParsedAmount => {
  try {
    const minor = toMinor(value, currency)
    if (minor <= 0) {
      return { ok: false, message: "Enter an amount greater than zero." }
    }
    return { ok: true, minor }
  } catch (error) {
    if (error instanceof MoneyError) {
      return {
        ok: false,
        message:
          error.code === "out_of_range"
            ? "That amount is too large."
            : "Enter an amount such as 12.40.",
      }
    }
    return { ok: false, message: "Enter an amount such as 12.40." }
  }
}
