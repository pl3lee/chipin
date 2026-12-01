import { CURRENCY_OPTIONS } from "./currencies"

// The currency a region uses day to day. ChipIn offers these codes, so the
// first-run flow can start on one the person recognises before they pick.
const REGION_CURRENCY: Record<string, string> = {
  AE: "AED",
  AR: "ARS",
  AT: "EUR",
  AU: "AUD",
  BE: "EUR",
  BG: "BGN",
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

// regionCurrency answers the currency for a two-letter region, or null when
// ChipIn does not offer one there.
export const regionCurrency = (region: string): string | null => {
  const currency = REGION_CURRENCY[region.trim().toUpperCase()]
  if (currency === undefined || !offered.has(currency)) {
    return null
  }
  return currency
}

// localeCurrency reads a BCP 47 tag such as "en-CA" or "sr-Latn-RS": the last
// two-letter subtag that names a region decides, so the language and the script
// never stand in for it.
export const localeCurrency = (locale: string): string | null => {
  const subtags = locale.replace(/_/g, "-").split("-")
  for (let index = subtags.length - 1; index > 0; index -= 1) {
    const subtag = subtags[index] ?? ""
    if (!/^[A-Za-z]{2}$/.test(subtag)) {
      continue
    }
    const currency = regionCurrency(subtag)
    if (currency !== null) {
      return currency
    }
    // A two-letter subtag that names no region ChipIn knows (a language or a
    // variant) is the end of the tag, so stop rather than read an earlier one.
    break
  }
  return null
}

// deviceCurrency reads the phone's own locale. Hermes ships Intl on both
// platforms, but a build without it leaves the caller on the server's currency.
export const deviceCurrency = (): string | null => {
  try {
    return localeCurrency(new Intl.DateTimeFormat().resolvedOptions().locale)
  } catch {
    return null
  }
}
