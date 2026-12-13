export type CurrencyOption = {
  code: string
  label: string
}

export const CURRENCY_OPTIONS: readonly CurrencyOption[] = [
  { code: "USD", label: "US Dollar" },
  { code: "EUR", label: "Euro" },
  { code: "GBP", label: "British Pound" },
  { code: "CAD", label: "Canadian Dollar" },
  { code: "AUD", label: "Australian Dollar" },
  { code: "NZD", label: "New Zealand Dollar" },
  { code: "JPY", label: "Japanese Yen" },
  { code: "CHF", label: "Swiss Franc" },
  { code: "SEK", label: "Swedish Krona" },
  { code: "NOK", label: "Norwegian Krone" },
  { code: "DKK", label: "Danish Krone" },
  { code: "PLN", label: "Polish Zloty" },
  { code: "CZK", label: "Czech Koruna" },
  { code: "HUF", label: "Hungarian Forint" },
  { code: "RON", label: "Romanian Leu" },
  { code: "BGN", label: "Bulgarian Lev" },
  { code: "TRY", label: "Turkish Lira" },
  { code: "ZAR", label: "South African Rand" },
  { code: "MXN", label: "Mexican Peso" },
  { code: "BRL", label: "Brazilian Real" },
  { code: "ARS", label: "Argentine Peso" },
  { code: "CLP", label: "Chilean Peso" },
  { code: "COP", label: "Colombian Peso" },
  { code: "PEN", label: "Peruvian Sol" },
  { code: "INR", label: "Indian Rupee" },
  { code: "SGD", label: "Singapore Dollar" },
  { code: "HKD", label: "Hong Kong Dollar" },
  { code: "CNY", label: "Chinese Yuan" },
  { code: "KRW", label: "South Korean Won" },
  { code: "THB", label: "Thai Baht" },
  { code: "VND", label: "Vietnamese Dong" },
  { code: "IDR", label: "Indonesian Rupiah" },
  { code: "MYR", label: "Malaysian Ringgit" },
  { code: "PHP", label: "Philippine Peso" },
  { code: "AED", label: "UAE Dirham" },
  { code: "SAR", label: "Saudi Riyal" },
  { code: "ILS", label: "Israeli New Shekel" },
  { code: "EGP", label: "Egyptian Pound" },
  { code: "KES", label: "Kenyan Shilling" },
  { code: "NGN", label: "Nigerian Naira" },
  { code: "KWD", label: "Kuwaiti Dinar" },
  { code: "BHD", label: "Bahraini Dinar" },
  { code: "JOD", label: "Jordanian Dinar" },
  { code: "OMR", label: "Omani Rial" },
  { code: "TND", label: "Tunisian Dinar" },
]

export const currencyOption = (code: string): CurrencyOption =>
  CURRENCY_OPTIONS.find((option) => option.code === code) ?? {
    code,
    label: code,
  }

export const currencyPluralName = (code: string): string => {
  try {
    const formatted = new Intl.NumberFormat("en", {
      currency: code,
      currencyDisplay: "name",
      style: "currency",
    }).format(2)
    const name = formatted.replace(/^[0-9][0-9.,\s]*/, "").trim()
    return name === "" ? code : name
  } catch {
    return code
  }
}

export const searchCurrencies = (query: string): readonly CurrencyOption[] => {
  const needle = query.trim().toLowerCase()
  if (needle === "") {
    return CURRENCY_OPTIONS
  }

  return CURRENCY_OPTIONS.filter(
    (option) =>
      option.code.toLowerCase().includes(needle) ||
      option.label.toLowerCase().includes(needle)
  )
}
