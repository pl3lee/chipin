import { describeRecurrence, nextOccurrence, type Frequency, type RecurrenceRule } from "@chipin/domain";
import { validationError } from "../errors";

export interface RecurrenceSpec {
  frequency: Frequency;
  interval: number;
  anchor: Date;
  endDate?: Date | null;
}

const FREQUENCIES: readonly Frequency[] = ["daily", "weekly", "monthly", "yearly"];

/** Validate a recurrence payload before it reaches the database. */
export function assertRecurrence(spec: { frequency: string; interval?: number; anchor?: Date; endDate?: Date | null }): void {
  if (!FREQUENCIES.includes(spec.frequency as Frequency)) {
    throw validationError("frequency must be daily, weekly, monthly or yearly", { frequency: "invalid" });
  }
  const interval = spec.interval ?? 1;
  if (!Number.isInteger(interval) || interval < 1 || interval > 365) {
    throw validationError("interval must be a whole number between 1 and 365", { interval: "invalid" });
  }
  if (spec.endDate && spec.anchor && spec.endDate.getTime() < spec.anchor.getTime()) {
    throw validationError("The end date cannot be before the first occurrence", { endDate: "invalid" });
  }
}

export function toRule(spec: RecurrenceSpec): RecurrenceRule {
  return {
    frequency: spec.frequency,
    interval: Math.max(1, Math.floor(spec.interval || 1)),
    anchor: spec.anchor,
    endDate: spec.endDate ?? null,
  };
}

export function nextRunAt(spec: RecurrenceSpec, after: Date = new Date()): Date | null {
  return nextOccurrence(toRule(spec), after);
}

export function scheduleLabel(spec: RecurrenceSpec): string {
  return describeRecurrence(toRule(spec));
}

/**
 * Every scheduled occurrence in (from, now], oldest first. This is the single source of truth for
 * cron catch-up: the caller advances nextRunAt to the last occurrence + 1 and never re-derives past
 * runs, which makes a repeated cron tick a no-op.
 */
export function dueOccurrences(rule: RecurrenceRule, from: Date, now: Date, limit = 50): Date[] {
  const out: Date[] = [];
  let cursor = new Date(from.getTime() - 1);
  const hardLimit = Math.min(Math.max(limit, 1), 200);
  for (let i = 0; i < hardLimit; i += 1) {
    const next = nextOccurrence(rule, cursor);
    if (!next || next.getTime() > now.getTime()) break;
    out.push(next);
    cursor = next;
  }
  return out;
}

/** nextRunAt after materializing the given occurrence (null once the rule has ended). */
export function advanceNextRunAt(rule: RecurrenceRule, lastOccurrence: Date): Date | null {
  return nextOccurrence(rule, lastOccurrence);
}

/** A stable key for one generated expense: a recurring run is unique per (recurringId, spentAt). */
export function occurrenceKey(recurringId: string, occurrence: Date): string {
  return `${recurringId}@${occurrence.toISOString()}`;
}
