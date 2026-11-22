import { describe, expect, it } from "vitest";
import {
  advanceNextRunAt,
  assertRecurrence,
  dueOccurrences,
  occurrenceKey,
  toRule,
} from "@chipin/core/recurring";

const dailySpec = {
  frequency: "daily" as const,
  interval: 1,
  anchor: new Date("2024-01-01T09:00:00Z"),
  endDate: null,
};

describe("recurring schedules", () => {
  it("lists every due occurrence in the window", () => {
    const rule = toRule(dailySpec);
    const due = dueOccurrences(rule, rule.anchor, new Date("2024-01-04T09:00:00Z"));
    expect(due.map((date) => date.toISOString())).toEqual([
      "2024-01-01T09:00:00.000Z",
      "2024-01-02T09:00:00.000Z",
      "2024-01-03T09:00:00.000Z",
      "2024-01-04T09:00:00.000Z",
    ]);
  });

  it("is idempotent across repeated cron ticks", () => {
    const rule = toRule(dailySpec);
    const now = new Date("2024-01-03T10:00:00Z");
    const created = new Set<string>();
    let next = rule.anchor;

    // First tick catches up on the backlog.
    for (const occurrence of dueOccurrences(rule, next, now)) {
      created.add(occurrenceKey("r1", occurrence));
      next = advanceNextRunAt(rule, occurrence) ?? next;
    }
    expect(created.size).toBe(3);

    // Second tick sees only a future occurrence: nothing new is created.
    const secondTick = dueOccurrences(rule, next, now);
    expect(secondTick).toEqual([]);
    for (const occurrence of secondTick) created.add(occurrenceKey("r1", occurrence));
    expect(created.size).toBe(3);
  });

  it("clamps monthly runs to the last day of short months", () => {
    const rule = toRule({ frequency: "monthly", interval: 1, anchor: new Date("2024-01-31T09:00:00Z"), endDate: null });
    const next = advanceNextRunAt(rule, new Date("2024-01-31T09:00:00Z"));
    expect(next?.toISOString()).toBe("2024-02-29T09:00:00.000Z");
  });

  it("stops at the end date", () => {
    const rule = toRule({ ...dailySpec, endDate: new Date("2024-01-02T00:00:00Z") });
    const due = dueOccurrences(rule, rule.anchor, new Date("2024-01-05T00:00:00Z"));
    expect(due.length).toBe(2);
    expect(dueOccurrences(rule, new Date("2024-01-03T00:00:00Z"), new Date("2024-01-05T00:00:00Z"))).toEqual([]);
  });

  it("rejects a non-positive interval", () => {
    expect(() => assertRecurrence({ frequency: "daily", interval: 0 })).toThrowError(/interval/);
    expect(() => assertRecurrence({ frequency: "fortnightly", interval: 1 })).toThrowError(/frequency/);
  });
});
