export type CurrencyOption = {
  code: string
  label: string
  plural: string
}

export const CURRENCY_OPTIONS: readonly CurrencyOption[] = [
  { code: "USD", label: "US Dollar", plural: "US dollars" },
  { code: "EUR", label: "Euro", plural: "euros" },
  { code: "GBP", label: "British Pound", plural: "British pounds" },
  { code: "CAD", label: "Canadian Dollar", plural: "Canadian dollars" },
  { code: "AUD", label: "Australian Dollar", plural: "Australian dollars" },
  { code: "NZD", label: "New Zealand Dollar", plural: "New Zealand dollars" },
  { code: "JPY", label: "Japanese Yen", plural: "Japanese yen" },
  { code: "CHF", label: "Swiss Franc", plural: "Swiss francs" },
  { code: "SEK", label: "Swedish Krona", plural: "Swedish kronor" },
  { code: "NOK", label: "Norwegian Krone", plural: "Norwegian kroner" },
  { code: "DKK", label: "Danish Krone", plural: "Danish kroner" },
  { code: "PLN", label: "Polish Zloty", plural: "Polish zlotys" },
  { code: "CZK", label: "Czech Koruna", plural: "Czech korunas" },
  { code: "HUF", label: "Hungarian Forint", plural: "Hungarian forints" },
  { code: "RON", label: "Romanian Leu", plural: "Romanian lei" },
  { code: "BGN", label: "Bulgarian Lev", plural: "Bulgarian leva" },
  { code: "TRY", label: "Turkish Lira", plural: "Turkish lira" },
  { code: "ZAR", label: "South African Rand", plural: "South African rand" },
  { code: "MXN", label: "Mexican Peso", plural: "Mexican pesos" },
  { code: "BRL", label: "Brazilian Real", plural: "Brazilian reals" },
  { code: "ARS", label: "Argentine Peso", plural: "Argentine pesos" },
  { code: "CLP", label: "Chilean Peso", plural: "Chilean pesos" },
  { code: "COP", label: "Colombian Peso", plural: "Colombian pesos" },
  { code: "PEN", label: "Peruvian Sol", plural: "Peruvian soles" },
  { code: "INR", label: "Indian Rupee", plural: "Indian rupees" },
  { code: "SGD", label: "Singapore Dollar", plural: "Singapore dollars" },
  { code: "HKD", label: "Hong Kong Dollar", plural: "Hong Kong dollars" },
  { code: "CNY", label: "Chinese Yuan", plural: "Chinese yuan" },
  { code: "KRW", label: "South Korean Won", plural: "South Korean won" },
  { code: "THB", label: "Thai Baht", plural: "Thai baht" },
  { code: "VND", label: "Vietnamese Dong", plural: "Vietnamese dong" },
  { code: "IDR", label: "Indonesian Rupiah", plural: "Indonesian rupiah" },
  { code: "MYR", label: "Malaysian Ringgit", plural: "Malaysian ringgit" },
  { code: "PHP", label: "Philippine Peso", plural: "Philippine pesos" },
  { code: "AED", label: "UAE Dirham", plural: "UAE dirhams" },
  { code: "SAR", label: "Saudi Riyal", plural: "Saudi riyals" },
  { code: "ILS", label: "Israeli New Shekel", plural: "Israeli new shekels" },
  { code: "EGP", label: "Egyptian Pound", plural: "Egyptian pounds" },
  { code: "KES", label: "Kenyan Shilling", plural: "Kenyan shillings" },
  { code: "NGN", label: "Nigerian Naira", plural: "Nigerian naira" },
  { code: "KWD", label: "Kuwaiti Dinar", plural: "Kuwaiti dinars" },
  { code: "BHD", label: "Bahraini Dinar", plural: "Bahraini dinars" },
  { code: "JOD", label: "Jordanian Dinar", plural: "Jordanian dinars" },
  { code: "OMR", label: "Omani Rial", plural: "Omani rials" },
  { code: "TND", label: "Tunisian Dinar", plural: "Tunisian dinars" },
]

// Balances can sit in a currency the picker does not offer, such as the
// Taiwan dollar the seed adds for the fallback rates provider.
const PLURALS_OUTSIDE_THE_PICKER: Readonly<Record<string, string>> = {
  TWD: "New Taiwan dollars",
}

export const currencyOption = (code: string): CurrencyOption =>
  CURRENCY_OPTIONS.find((option) => option.code === code) ?? {
    code,
    label: code,
    plural: code,
  }

export const currencyPluralName = (code: string): string =>
  CURRENCY_OPTIONS.find((option) => option.code === code)?.plural ??
  PLURALS_OUTSIDE_THE_PICKER[code] ??
  code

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
