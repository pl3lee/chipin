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

// Hermes lacks Intl narrowSymbol data for some currencies, so the form each
// currency draws with is spelled out here and used for every symbol display.
const CURRENCY_SYMBOLS: Readonly<Record<string, string>> = {
  AED: "AED",
  ARS: "ARS",
  AUD: "A$",
  BGN: "BGN",
  BHD: "BHD",
  BRL: "R$",
  CAD: "CA$",
  CHF: "CHF",
  CLP: "CLP",
  CNY: "¥",
  COP: "COP",
  CZK: "Kč",
  DKK: "kr",
  EGP: "E£",
  EUR: "€",
  GBP: "£",
  HKD: "HK$",
  HUF: "Ft",
  IDR: "Rp",
  ILS: "₪",
  INR: "₹",
  JOD: "JOD",
  JPY: "¥",
  KES: "KES",
  KRW: "₩",
  KWD: "KWD",
  MXN: "MX$",
  MYR: "RM",
  NGN: "₦",
  NOK: "kr",
  NZD: "NZ$",
  OMR: "OMR",
  PEN: "PEN",
  PHP: "₱",
  PLN: "zł",
  RON: "lei",
  SAR: "SAR",
  SEK: "kr",
  SGD: "SGD",
  THB: "฿",
  TND: "TND",
  TRY: "₺",
  TWD: "NT$",
  USD: "$",
  VND: "₫",
  ZAR: "R",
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

export const currencySymbol = (currency: string): string => {
  const currencyCode = normalizeCurrency(currency)
  const known = CURRENCY_SYMBOLS[currencyCode]
  return (
    known ?? currencyPart(currencyCode, defaultCurrencyDisplay(currencyCode))
  )
}

type DecimalFormatterKey = {
  exponent: number
  locale: string
  signDisplay: SignDisplayOption
}

const decimalFormatters = new Map<string, Intl.NumberFormat>()

const decimalFormatter = (key: DecimalFormatterKey): Intl.NumberFormat => {
  const id = [key.locale, key.signDisplay, key.exponent].join("\u0000")
  const cached = decimalFormatters.get(id)
  if (cached) {
    return cached
  }

  const formatter = new Intl.NumberFormat(key.locale, {
    maximumFractionDigits: key.exponent,
    minimumFractionDigits: key.exponent,
    signDisplay: key.signDisplay,
    style: "decimal",
  })
  decimalFormatters.set(id, formatter)

  return formatter
}

const SYMBOL_NEEDS_SPACE = /[\p{L}\p{N}]$/u

const withCurrencySymbol = (number: string, symbol: string): string => {
  const sign = number.startsWith("-") || number.startsWith("+") ? number[0] : ""
  const digits = sign === "" ? number : number.slice(1)
  const gap = SYMBOL_NEEDS_SPACE.test(symbol) ? "\u00a0" : ""
  return sign + symbol + gap + digits
}

const usesSymbolDisplay = (display: CurrencyDisplayOption): boolean =>
  display === "symbol" || display === "narrowSymbol"

export const formatMoney = (
  amountMinor: number,
  currency: string,
  options: FormatMoneyOptions = {}
): string => {
  const exponent = minorExponent(currency)
  const currencyCode = normalizeCurrency(currency)
  const locale = options.locale ?? "en-US"
  const signDisplay = options.signDisplay ?? "auto"
  const display =
    options.currencyDisplay ?? defaultCurrencyDisplay(currencyCode)
  const value = amountMinor / 10 ** exponent

  if (usesSymbolDisplay(display)) {
    return withCurrencySymbol(
      decimalFormatter({ exponent, locale, signDisplay }).format(value),
      currencySymbol(currencyCode)
    )
  }

  return currencyFormatter({
    currencyCode,
    currencyDisplay: display,
    exponent,
    locale,
    signDisplay,
  }).format(value)
}

export const formatApproximateMoney = (
  amountMinor: number,
  currency: string
): string => `≈ ${formatMoney(Math.abs(amountMinor), currency)}`
