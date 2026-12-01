import { CURRENCY_OPTIONS } from "./currencies"

const REGION_CURRENCY: Record<string, string> = {
  AE: "AED",
  AR: "ARS",
  AT: "EUR",
  AU: "AUD",
  BE: "EUR",
  BH: "BHD",
  BR: "BRL",
  CA: "CAD",
  CH: "CHF",
  CL: "CLP",
  CN: "CNY",
  CO: "COP",
  CY: "EUR",
  CZ: "CZK",
  DE: "EUR",
  DK: "DKK",
  EE: "EUR",
  EG: "EGP",
  ES: "EUR",
  FI: "EUR",
  FR: "EUR",
  GB: "GBP",
  GR: "EUR",
  HK: "HKD",
  HR: "EUR",
  HU: "HUF",
  ID: "IDR",
  IE: "EUR",
  IL: "ILS",
  IN: "INR",
  IT: "EUR",
  JO: "JOD",
  JP: "JPY",
  KE: "KES",
  KR: "KRW",
  KW: "KWD",
  LI: "CHF",
  LT: "EUR",
  LU: "EUR",
  LV: "EUR",
  MT: "EUR",
  MX: "MXN",
  MY: "MYR",
  NG: "NGN",
  NL: "EUR",
  NO: "NOK",
  NZ: "NZD",
  OM: "OMR",
  PE: "PEN",
  PH: "PHP",
  PL: "PLN",
  PT: "EUR",
  RO: "RON",
  SA: "SAR",
  SE: "SEK",
  SG: "SGD",
  SI: "EUR",
  SK: "EUR",
  TH: "THB",
  TN: "TND",
  TR: "TRY",
  US: "USD",
  VN: "VND",
  ZA: "ZAR",
}

const offered = new Set(CURRENCY_OPTIONS.map((option) => option.code))

// Bulgaria adopts the euro on 1 January 2026.
const BG_EUR_FROM = Date.UTC(2026, 0, 1)

const currencyOf = (region: string, now: Date): string | undefined => {
  if (region === "BG") {
    return now.getTime() >= BG_EUR_FROM ? "EUR" : "BGN"
  }
  return REGION_CURRENCY[region]
}

/** Answers the currency of a two-letter region ChipIn offers, or null. */
export const regionCurrency = (
  region: string,
  now: Date = new Date()
): string | null => {
  const currency = currencyOf(region.trim().toUpperCase(), now)
  if (currency === undefined || !offered.has(currency)) {
    return null
  }
  return currency
}

/** Reads the region out of a BCP 47 tag such as "en-CA" or "sr-Latn-RS". */
export const localeCurrency = (
  locale: string,
  now: Date = new Date()
): string | null => {
  const subtags = locale.replace(/_/g, "-").split("-")
  for (let index = subtags.length - 1; index > 0; index -= 1) {
    const subtag = subtags[index] ?? ""
    if (!/^[A-Za-z]{2}$/.test(subtag)) {
      continue
    }
    const currency = regionCurrency(subtag, now)
    if (currency !== null) {
      return currency
    }
    break
  }
  return null
}

/** Reads the phone's own locale; a build without Intl answers null. */
export const deviceCurrency = (now: Date = new Date()): string | null => {
  try {
    return localeCurrency(
      new Intl.DateTimeFormat().resolvedOptions().locale,
      now
    )
  } catch {
    return null
  }
}
