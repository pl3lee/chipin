export interface Currency {
  code: string;
  symbol: string;
  name: string;
  minorUnits: number;
}

export const CURRENCIES: readonly Currency[] = [
  { code: "USD", symbol: "$", name: "US Dollar", minorUnits: 2 },
  { code: "EUR", symbol: "€", name: "Euro", minorUnits: 2 },
  { code: "GBP", symbol: "£", name: "British Pound", minorUnits: 2 },
  { code: "CAD", symbol: "CA$", name: "Canadian Dollar", minorUnits: 2 },
  { code: "AUD", symbol: "A$", name: "Australian Dollar", minorUnits: 2 },
  { code: "NZD", symbol: "NZ$", name: "New Zealand Dollar", minorUnits: 2 },
  { code: "JPY", symbol: "¥", name: "Japanese Yen", minorUnits: 0 },
  { code: "CNY", symbol: "CN¥", name: "Chinese Yuan", minorUnits: 2 },
  { code: "TWD", symbol: "NT$", name: "New Taiwan Dollar", minorUnits: 2 },
  { code: "HKD", symbol: "HK$", name: "Hong Kong Dollar", minorUnits: 2 },
  { code: "SGD", symbol: "S$", name: "Singapore Dollar", minorUnits: 2 },
  { code: "KRW", symbol: "₩", name: "South Korean Won", minorUnits: 0 },
  { code: "INR", symbol: "₹", name: "Indian Rupee", minorUnits: 2 },
  { code: "CHF", symbol: "CHF", name: "Swiss Franc", minorUnits: 2 },
  { code: "SEK", symbol: "kr", name: "Swedish Krona", minorUnits: 2 },
  { code: "NOK", symbol: "kr", name: "Norwegian Krone", minorUnits: 2 },
  { code: "DKK", symbol: "kr", name: "Danish Krone", minorUnits: 2 },
  { code: "PLN", symbol: "zł", name: "Polish Zloty", minorUnits: 2 },
  { code: "CZK", symbol: "Kč", name: "Czech Koruna", minorUnits: 2 },
  { code: "HUF", symbol: "Ft", name: "Hungarian Forint", minorUnits: 2 },
  { code: "TRY", symbol: "₺", name: "Turkish Lira", minorUnits: 2 },
  { code: "ILS", symbol: "₪", name: "Israeli New Shekel", minorUnits: 2 },
  { code: "AED", symbol: "AED", name: "UAE Dirham", minorUnits: 2 },
  { code: "SAR", symbol: "SAR", name: "Saudi Riyal", minorUnits: 2 },
  { code: "THB", symbol: "฿", name: "Thai Baht", minorUnits: 2 },
  { code: "IDR", symbol: "Rp", name: "Indonesian Rupiah", minorUnits: 2 },
  { code: "MYR", symbol: "RM", name: "Malaysian Ringgit", minorUnits: 2 },
  { code: "PHP", symbol: "₱", name: "Philippine Peso", minorUnits: 2 },
  { code: "VND", symbol: "₫", name: "Vietnamese Dong", minorUnits: 0 },
  { code: "BRL", symbol: "R$", name: "Brazilian Real", minorUnits: 2 },
  { code: "MXN", symbol: "MX$", name: "Mexican Peso", minorUnits: 2 },
  { code: "ARS", symbol: "AR$", name: "Argentine Peso", minorUnits: 2 },
  { code: "CLP", symbol: "CL$", name: "Chilean Peso", minorUnits: 0 },
  { code: "COP", symbol: "CO$", name: "Colombian Peso", minorUnits: 2 },
  { code: "ZAR", symbol: "R", name: "South African Rand", minorUnits: 2 },
  { code: "NGN", symbol: "₦", name: "Nigerian Naira", minorUnits: 2 },
  { code: "KES", symbol: "KSh", name: "Kenyan Shilling", minorUnits: 2 },
  { code: "EGP", symbol: "E£", name: "Egyptian Pound", minorUnits: 2 },
  { code: "RUB", symbol: "₽", name: "Russian Ruble", minorUnits: 2 },
  { code: "UAH", symbol: "₴", name: "Ukrainian Hryvnia", minorUnits: 2 },
  { code: "ISK", symbol: "kr", name: "Icelandic Krona", minorUnits: 0 },
  { code: "PKR", symbol: "₨", name: "Pakistani Rupee", minorUnits: 2 },
  { code: "BDT", symbol: "৳", name: "Bangladeshi Taka", minorUnits: 2 },
  { code: "LKR", symbol: "Rs", name: "Sri Lankan Rupee", minorUnits: 2 },
  { code: "MAD", symbol: "DH", name: "Moroccan Dirham", minorUnits: 2 },
];

const byCode = new Map(CURRENCIES.map((c) => [c.code, c]));

export function getCurrency(code: string): Currency {
  return (
    byCode.get(code.toUpperCase()) ?? {
      code: code.toUpperCase(),
      symbol: code.toUpperCase(),
      name: code.toUpperCase(),
      minorUnits: 2,
    }
  );
}

export function isSupportedCurrency(code: string): boolean {
  return byCode.has(code.toUpperCase());
}

export function minorUnitsFor(code: string): number {
  return getCurrency(code).minorUnits;
}
