import { describe, expect, it } from "vitest";
import { aggregateInsights, type InsightRow } from "@chipin/core/insights";

const dining = { id: "c1", name: "Dining", icon: "utensils", color: "#f00", isSystem: true };
const travel = { id: "c2", name: "Travel", icon: "plane", color: "#0f0", isSystem: true };

const rows: InsightRow[] = [
  {
    id: "e1",
    spentAt: new Date("2024-01-05T12:00:00Z"),
    amountMinor: 1000,
    baseAmountMinor: 1000,
    category: dining,
    groupId: "g1",
    groupName: "Trip",
    groupEmoji: "✈️",
    payers: [{ memberId: "m1", amountMinor: 1000 }],
  },
  {
    id: "e2",
    spentAt: new Date("2024-01-20T12:00:00Z"),
    amountMinor: 2000,
    baseAmountMinor: 2000,
    category: travel,
    groupId: "g1",
    groupName: "Trip",
    groupEmoji: "✈️",
    payers: [{ memberId: "m2", amountMinor: 2000 }],
  },
  {
    id: "e3",
    spentAt: new Date("2024-02-02T12:00:00Z"),
    amountMinor: 2000,
    baseAmountMinor: 2000,
    category: null,
    groupId: "g2",
    groupName: "House",
    groupEmoji: "🏠",
    payers: [{ memberId: "m1", amountMinor: 2000 }],
  },
];

describe("insight aggregation", () => {
  const result = aggregateInsights(rows, {
    from: new Date("2024-01-01T00:00:00Z"),
    to: new Date("2024-02-01T00:00:00Z"),
    currency: "USD",
    previousTotalMinor: 4000,
  });

  it("totals and compares with the previous window", () => {
    expect(result.totalMinor).toBe(5000);
    expect(result.previousTotalMinor).toBe(4000);
    expect(result.deltaPct).toBe(25);
    expect(result.count).toBe(3);
    expect(result.averagePerDayMinor).toBe(161);
  });

  it("buckets by month in UTC, oldest first", () => {
    expect(result.byMonth).toEqual([
      { month: "2024-01", amountMinor: 3000 },
      { month: "2024-02", amountMinor: 2000 },
    ]);
  });

  it("buckets by category and keeps uncategorised spending", () => {
    const byName = Object.fromEntries(
      result.byCategory.map((entry) => [entry.category?.name ?? "none", entry.amountMinor]),
    );
    expect(byName).toEqual({ Dining: 1000, Travel: 2000, none: 2000 });
    expect(result.byCategory[0]?.share).toBeCloseTo(0.4, 3);
  });

  it("buckets by group and by payer", () => {
    expect(result.byGroup.map((entry) => entry.groupId)).toEqual(["g1", "g2"]);
    expect(result.byGroup[0]?.amountMinor).toBe(3000);
    const byMember = Object.fromEntries(result.byMember.map((entry) => [entry.memberId, entry.amountMinor]));
    expect(byMember).toEqual({ m1: 3000, m2: 2000 });
  });

  it("returns a null delta when there is no previous spending", () => {
    const empty = aggregateInsights([], {
      from: new Date("2024-03-01T00:00:00Z"),
      to: new Date("2024-04-01T00:00:00Z"),
      currency: "USD",
      previousTotalMinor: 0,
    });
    expect(empty.deltaPct).toBeNull();
    expect(empty.totalMinor).toBe(0);
    expect(empty.byMonth).toEqual([]);
  });
});
