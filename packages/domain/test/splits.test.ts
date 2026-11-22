import { describe, expect, it } from "vitest";
import { resolveSplits, sumItemizedShares } from "../src/index";

describe("resolveSplits", () => {
  it("equal", () => {
    expect(resolveSplits({ total: 100, method: "equal", participants: [{ key: "a" }, { key: "b" }, { key: "c" }] })).toEqual([
      { key: "a", amount: 34, weight: 1 },
      { key: "b", amount: 33, weight: 1 },
      { key: "c", amount: 33, weight: 1 },
    ]);
  });

  it("shares", () => {
    const out = resolveSplits({
      total: 1200,
      method: "shares",
      participants: [
        { key: "a", weight: 1 },
        { key: "b", weight: 2 },
        { key: "c", weight: 3 },
      ],
    });
    expect(out.map((s) => s.amount)).toEqual([200, 400, 600]);
  });

  it("percent", () => {
    const out = resolveSplits({
      total: 1000,
      method: "percent",
      participants: [
        { key: "a", weight: 33.33 },
        { key: "b", weight: 33.33 },
        { key: "c", weight: 33.34 },
      ],
    });
    expect(out.reduce((a, b) => a + b.amount, 0)).toBe(1000);
  });

  it("percent must total 100", () => {
    expect(() =>
      resolveSplits({ total: 100, method: "percent", participants: [{ key: "a", weight: 40 }, { key: "b", weight: 40 }] }),
    ).toThrow(/100/);
  });

  it("exact", () => {
    expect(
      resolveSplits({
        total: 1000,
        method: "exact",
        participants: [
          { key: "a", amount: 999 },
          { key: "b", amount: 1 },
        ],
      }).map((s) => s.amount),
    ).toEqual([999, 1]);
    expect(() =>
      resolveSplits({ total: 1000, method: "exact", participants: [{ key: "a", amount: 1 }, { key: "b", amount: 1 }] }),
    ).toThrow();
  });

  it("adjustment", () => {
    const out = resolveSplits({
      total: 10000,
      method: "adjustment",
      participants: [
        { key: "a", amount: 2000 },
        { key: "b", amount: -1000 },
        { key: "c", amount: 0 },
      ],
    });
    expect(out.reduce((a, b) => a + b.amount, 0)).toBe(10000);
    // remainder 9000 split three ways
    expect(out[0]!.amount).toBe(2000 + 3000);
    expect(out[1]!.amount).toBe(-1000 + 3000);
    expect(out[2]!.amount).toBe(3000);
  });

  it("itemized totals must match", () => {
    const shares = sumItemizedShares([
      { id: "1", amount: 500, sharedBy: ["a", "b"] },
      { id: "2", amount: 300, sharedBy: ["a"] },
    ]);
    expect(shares).toEqual({ a: 550, b: 250 });
    expect(
      resolveSplits({
        total: 800,
        method: "itemized",
        participants: [
          { key: "a", amount: shares.a },
          { key: "b", amount: shares.b },
        ],
      }).map((s) => s.amount),
    ).toEqual([550, 250]);
  });

  it("rejects duplicate participants", () => {
    expect(() => resolveSplits({ total: 10, method: "equal", participants: [{ key: "a" }, { key: "a" }] })).toThrow();
  });
});
