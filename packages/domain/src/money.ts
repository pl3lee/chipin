/** Money is always an integer count of a currency's minor unit (cents, yen, fils…). */
export type Minor = number;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MoneyError";
  }
}

export function assertMinor(value: number, label = "amount"): void {
  if (!Number.isSafeInteger(value)) {
    throw new MoneyError(`${label} must be a safe integer of minor units, got ${value}`);
  }
}

export function assertPositiveMinor(value: number, label = "amount"): void {
  assertMinor(value, label);
  if (value <= 0) throw new MoneyError(`${label} must be positive, got ${value}`);
}

/**
 * Split an integer total across integer weights, preserving the total exactly.
 * Largest-remainder method with a stable tie-break on index, so results are deterministic.
 */
export function allocate(total: number, weights: readonly number[]): number[] {
  assertMinor(total, "total");
  if (weights.length === 0) {
    if (total === 0) return [];
    throw new MoneyError("cannot allocate a non-zero total across zero weights");
  }
  if (weights.some((w) => !Number.isFinite(w) || w < 0)) {
    throw new MoneyError("weights must be finite and non-negative");
  }
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0) {
    if (total === 0) return weights.map(() => 0);
    throw new MoneyError("cannot allocate a non-zero total across zero weights");
  }
  const sign = total < 0 ? -1 : 1;
  const magnitude = Math.abs(total);
  const exact = weights.map((w) => (magnitude * w) / sum);
  const floors = exact.map((v) => Math.floor(v));
  let remainder = magnitude - floors.reduce((a, b) => a + b, 0);
  const order = exact
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  const out = floors.slice();
  for (let k = 0; k < order.length && remainder > 0; k += 1) {
    const entry = order[k];
    if (!entry) break;
    out[entry.i] = (out[entry.i] ?? 0) + 1;
    remainder -= 1;
  }
  return out.map((v) => v * sign);
}

/** Round a decimal amount to an integer minor unit count, half away from zero. */
export function roundMinor(value: number): Minor {
  if (!Number.isFinite(value)) throw new MoneyError(`cannot round ${value}`);
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** Convert a minor-unit amount using a rate expressed as "1 unit of source = rate units of target". */
export function convertMinor(
  amount: Minor,
  rate: number,
  options: { fromMinorUnits?: number; toMinorUnits?: number } = {},
): Minor {
  assertMinor(amount);
  if (!Number.isFinite(rate) || rate <= 0) throw new MoneyError(`invalid rate ${rate}`);
  const from = options.fromMinorUnits ?? 2;
  const to = options.toMinorUnits ?? 2;
  const major = amount / 10 ** from;
  return roundMinor(major * rate * 10 ** to);
}

const formatterCache = new Map<string, Intl.NumberFormat>();

function fmt(currency: string, locale: string, maximumFractionDigits: number): Intl.NumberFormat {
  const key = `${locale}:${currency}:${maximumFractionDigits}`;
  let f = formatterCache.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits });
    formatterCache.set(key, f);
  }
  return f;
}

export function formatMoney(
  amount: Minor,
  currency: string,
  options: { locale?: string; minorUnits?: number; compact?: boolean } = {},
): string {
  const locale = options.locale ?? "en-US";
  const minorUnits = options.minorUnits ?? 2;
  const major = amount / 10 ** minorUnits;
  try {
    if (options.compact) {
      return new Intl.NumberFormat(locale, {
        style: "currency",
        currency,
        notation: "compact",
        maximumFractionDigits: 1,
      }).format(major);
    }
    return fmt(currency, locale, minorUnits).format(major);
  } catch {
    return `${major.toFixed(minorUnits)} ${currency}`;
  }
}

/** Parse user input ("12.50", "1,234.5", "€12", "-3") into minor units. */
export function parseMoney(input: string, options: { minorUnits?: number } = {}): Minor | null {
  const minorUnits = options.minorUnits ?? 2;
  let text = String(input).trim();
  if (!text) return null;
  let negative = false;
  if (/^\(.*\)$/.test(text)) {
    negative = true;
    text = text.slice(1, -1);
  }
  if (text.startsWith("-")) {
    negative = !negative;
    text = text.slice(1);
  }
  text = text.replace(/[^0-9.,]/g, "");
  if (!text) return null;
  const lastComma = text.lastIndexOf(",");
  const lastDot = text.lastIndexOf(".");
  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) text = text.replace(/\./g, "").replace(",", ".");
    else text = text.replace(/,/g, "");
  } else if (lastComma > -1) {
    const decimals = text.length - lastComma - 1;
    text = decimals > 0 && decimals <= 2 ? text.replace(",", ".") : text.replace(/,/g, "");
  }
  const value = Number.parseFloat(text);
  if (!Number.isFinite(value)) return null;
  const minor = roundMinor(value * 10 ** minorUnits);
  return negative ? -minor : minor;
}
