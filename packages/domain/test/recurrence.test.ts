import { describe, expect, it } from "vitest";
import { describeRecurrence, occurrencesBetween, nextOccurrence } from "../src/index";

const d = (s: string) => new Date(`${s}T12:00:00.000Z`);

describe("nextOccurrence", () => {
  it("weekly", () => {
    const rule = { frequency: "weekly" as const, anchor: d("2026-01-01") };
    expect(nextOccurrence(rule, d("2026-01-01"))?.toISOString()).toBe(d("2026-01-08").toISOString());
  });

  it("daily with interval", () => {
    const rule = { frequency: "daily" as const, interval: 3, anchor: d("2026-01-01") };
    expect(nextOccurrence(rule, d("2026-01-01"))?.toISOString().slice(0, 10)).toBe("2026-01-04");
  });

  it("monthly clamps to shorter months", () => {
    const rule = { frequency: "monthly" as const, anchor: d("2026-01-31") };
    expect(nextOccurrence(rule, d("2026-01-31"))?.toISOString().slice(0, 10)).toBe("2026-02-28");
  });

  it("stops at endDate", () => {
    const rule = { frequency: "daily" as const, anchor: d("2026-01-01"), endDate: d("2026-01-03") };
    expect(nextOccurrence(rule, d("2026-01-03"))).toBeNull();
  });

  it("handles anchors long in the past", () => {
    const rule = { frequency: "monthly" as const, anchor: d("2020-01-15") };
    const next = nextOccurrence(rule, d("2026-06-20"));
    expect(next?.toISOString().slice(0, 10)).toBe("2026-07-15");
  });

  it("yearly", () => {
    const rule = { frequency: "yearly" as const, anchor: d("2024-02-29") };
    expect(nextOccurrence(rule, d("2024-03-01"))?.toISOString().slice(0, 10)).toBe("2025-02-28");
  });

  it("lists occurrences", () => {
    const rule = { frequency: "weekly" as const, anchor: d("2026-01-01") };
    const list = occurrencesBetween(rule, d("2026-01-01"), d("2026-01-31"));
    expect(list).toHaveLength(5);
  });

  it("describes", () => {
    expect(describeRecurrence({ frequency: "monthly", interval: 1, anchor: d("2026-01-01") })).toBe("Every month");
    expect(describeRecurrence({ frequency: "weekly", interval: 2, anchor: d("2026-01-01") })).toBe("Every 2 weeks");
  });
});
