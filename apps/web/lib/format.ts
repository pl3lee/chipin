import { formatMoney, parseMoney, getCurrency } from "@chipin/domain";

export function money(amountMinor: number, currency: string, options: { compact?: boolean; locale?: string } = {}): string {
  const { minorUnits } = getCurrency(currency);
  return formatMoney(amountMinor, currency, { ...options, minorUnits });
}

export function signedMoney(amountMinor: number, currency: string, locale?: string): string {
  const formatted = money(Math.abs(amountMinor), currency, { locale });
  if (amountMinor === 0) return formatted;
  return `${amountMinor > 0 ? "+" : "−"}${formatted}`;
}

export function inputToMinor(value: string, currency: string): number | null {
  const { minorUnits } = getCurrency(currency);
  return parseMoney(value, { minorUnits });
}

export function minorToInput(amountMinor: number, currency: string): string {
  const { minorUnits } = getCurrency(currency);
  return (amountMinor / 10 ** minorUnits).toFixed(minorUnits);
}

export function formatDate(value: string | Date, options: Intl.DateTimeFormatOptions = {}): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: undefined, ...options }).format(date);
}

export function formatDateTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

export function relativeTime(value: string | Date): string {
  const date = typeof value === "string" ? new Date(value) : value;
  const diffMs = date.getTime() - Date.now();
  const abs = Math.abs(diffMs);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ["year", 31_536_000_000],
    ["month", 2_592_000_000],
    ["week", 604_800_000],
    ["day", 86_400_000],
    ["hour", 3_600_000],
    ["minute", 60_000],
  ];
  const formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  for (const [unit, ms] of units) {
    if (abs >= ms) return formatter.format(Math.round(diffMs / ms), unit);
  }
  return formatter.format(Math.round(diffMs / 1000), "second");
}

export function monthKey(date: Date | string): string {
  const d = typeof date === "string" ? new Date(date) : date;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export function monthLabel(key: string): string {
  const [year, month] = key.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", { month: "short" }).format(new Date(year ?? 2026, (month ?? 1) - 1, 1));
}
