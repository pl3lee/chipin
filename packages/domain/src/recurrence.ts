export type Frequency = "daily" | "weekly" | "monthly" | "yearly";

export interface RecurrenceRule {
  frequency: Frequency;
  /** Every N periods. 1 = every period. */
  interval?: number;
  /** First occurrence. Acts as the anchor for monthly/yearly clamping. */
  anchor: Date;
  /** Optional boundary (inclusive). */
  endDate?: Date | null;
  /** 0=Sunday … 6=Saturday, used by weekly rules. */
  weekday?: number | null;
  /** 1–31, used by monthly/yearly rules. */
  monthDay?: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDayUtc(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addMonthsClamped(date: Date, months: number, monthDay?: number | null): Date {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + months;
  const targetYear = year + Math.floor(month / 12);
  const targetMonth = ((month % 12) + 12) % 12;
  const desiredDay = monthDay ?? date.getUTCDate();
  const day = Math.min(desiredDay, daysInMonth(targetYear, targetMonth));
  return new Date(Date.UTC(targetYear, targetMonth, day, date.getUTCHours(), date.getUTCMinutes()));
}

/** The first occurrence strictly after `after` (exclusive), or null when the rule has ended. */
export function nextOccurrence(rule: RecurrenceRule, after: Date): Date | null {
  const interval = Math.max(1, Math.floor(rule.interval ?? 1));
  const end = rule.endDate ? startOfDayUtc(rule.endDate).getTime() + DAY_MS - 1 : null;
  let cursor = new Date(rule.anchor.getTime());
  if (!Number.isFinite(cursor.getTime())) throw new Error("invalid anchor date");
  if (cursor.getTime() > after.getTime()) {
    return end !== null && cursor.getTime() > end ? null : cursor;
  }

  // Fast-forward without looping one period at a time for old anchors.
  const elapsed = Math.max(0, after.getTime() - cursor.getTime());
  const approxPeriods =
    rule.frequency === "daily"
      ? Math.floor(elapsed / DAY_MS / interval) - 1
      : rule.frequency === "weekly"
        ? Math.floor(elapsed / (7 * DAY_MS) / interval) - 1
        : rule.frequency === "monthly"
          ? Math.floor(elapsed / (30 * DAY_MS) / interval) - 1
          : Math.floor(elapsed / (365 * DAY_MS) / interval) - 1;
  if (approxPeriods > 0) cursor = advance(rule, cursor, approxPeriods);

  for (let i = 0; i < 1000; i += 1) {
    cursor = advance(rule, cursor, 1);
    if (cursor.getTime() > after.getTime()) {
      if (end !== null && cursor.getTime() > end) return null;
      return cursor;
    }
  }
  return null;
}

function advance(rule: RecurrenceRule, from: Date, steps: number): Date {
  const interval = Math.max(1, Math.floor(rule.interval ?? 1)) * steps;
  switch (rule.frequency) {
    case "daily":
      return new Date(from.getTime() + interval * DAY_MS);
    case "weekly": {
      const shifted = new Date(from.getTime() + interval * 7 * DAY_MS);
      if (rule.weekday == null) return shifted;
      const delta = (rule.weekday - shifted.getUTCDay() + 7) % 7;
      return new Date(shifted.getTime() + delta * DAY_MS);
    }
    case "monthly":
      return addMonthsClamped(from, interval, rule.monthDay);
    case "yearly": {
      const targetYear = from.getUTCFullYear() + interval;
      const month = from.getUTCMonth();
      const desiredDay = rule.monthDay ?? from.getUTCDate();
      const day = Math.min(desiredDay, daysInMonth(targetYear, month));
      return new Date(Date.UTC(targetYear, month, day, from.getUTCHours(), from.getUTCMinutes()));
    }
    default: {
      const never: never = rule.frequency;
      throw new Error(`unknown frequency ${String(never)}`);
    }
  }
}

/** All occurrences in [from, to] — used by the calendar view and reminders. */
export function occurrencesBetween(rule: RecurrenceRule, from: Date, to: Date, limit = 500): Date[] {
  const out: Date[] = [];
  let cursor = new Date(from.getTime() - 1);
  for (let i = 0; i < limit; i += 1) {
    const next = nextOccurrence(rule, cursor);
    if (!next || next.getTime() > to.getTime()) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

export function describeRecurrence(rule: RecurrenceRule): string {
  const interval = Math.max(1, Math.floor(rule.interval ?? 1));
  const unit = rule.frequency === "daily" ? "day" : rule.frequency === "weekly" ? "week" : rule.frequency === "monthly" ? "month" : "year";
  return interval === 1 ? `Every ${unit}` : `Every ${interval} ${unit}s`;
}
