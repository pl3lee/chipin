export type RangeKey = "this-month" | "last-month" | "last-3-months" | "this-year" | "custom";

export const RANGE_OPTIONS: { key: RangeKey; label: string; short: string }[] = [
  { key: "this-month", label: "This month", short: "This month" },
  { key: "last-month", label: "Last month", short: "Last month" },
  { key: "last-3-months", label: "Last 3 months", short: "3 months" },
  { key: "this-year", label: "This year", short: "This year" },
  { key: "custom", label: "Custom range", short: "Custom" },
];

export function isRangeKey(value: string | undefined): value is RangeKey {
  return RANGE_OPTIONS.some((option) => option.key === value);
}

function startOfMonth(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
}

function startOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function endOfDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 23, 59, 59, 999));
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export interface ResolvedRange {
  key: RangeKey;
  from: string;
  to: string;
  fromDay: string;
  toDay: string;
  label: string;
}

/**
 * Turn a range key (or explicit custom days) into ISO instants for GET /api/insights.
 * Days are interpreted as UTC so a shared link resolves to the same window everywhere.
 */
export function resolveRange(
  rawKey: string | undefined,
  rawFrom: string | undefined,
  rawTo: string | undefined,
  now = new Date(),
): ResolvedRange {
  const key = isRangeKey(rawKey) ? rawKey : "this-month";
  const today = endOfDay(now);

  if (key === "custom") {
    const fallbackFrom = startOfMonth(now);
    const fromDate = rawFrom && ISO_DAY.test(rawFrom) ? new Date(`${rawFrom}T00:00:00.000Z`) : fallbackFrom;
    const toDate = rawTo && ISO_DAY.test(rawTo) ? new Date(`${rawTo}T23:59:59.999Z`) : today;
    const [start, end] = fromDate <= toDate ? [fromDate, toDate] : [startOfDay(toDate), endOfDay(fromDate)];
    return {
      key,
      from: start.toISOString(),
      to: end.toISOString(),
      fromDay: start.toISOString().slice(0, 10),
      toDay: end.toISOString().slice(0, 10),
      label: `${start.toISOString().slice(0, 10)} → ${end.toISOString().slice(0, 10)}`,
    };
  }

  let start: Date;
  let end: Date = today;
  if (key === "last-month") {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
    end = new Date(startOfMonth(now).getTime() - 1);
  } else if (key === "last-3-months") {
    start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  } else if (key === "this-year") {
    start = new Date(Date.UTC(now.getUTCFullYear(), 0, 1));
  } else {
    start = startOfMonth(now);
  }

  return {
    key,
    from: start.toISOString(),
    to: end.toISOString(),
    fromDay: start.toISOString().slice(0, 10),
    toDay: end.toISOString().slice(0, 10),
    label: RANGE_OPTIONS.find((option) => option.key === key)?.label ?? "This month",
  };
}
