import { describe, expect, it } from "vitest";
import { allocate, convertMinor, formatMoney, parseMoney, roundMinor } from "../src/index";

describe("allocate", () => {
  it("splits evenly and preserves the total", () => {
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    expect(allocate(100, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
  });
  it("handles weights", () => {
    expect(allocate(1000, [1, 2, 7])).toEqual([100, 200, 700]);
  });
  it("handles negative totals (refunds)", () => {
    expect(allocate(-100, [1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(-100);
  });
  it("is deterministic for ties", () => {
    expect(allocate(10, [1, 1, 1])).toEqual([4, 3, 3]);
    expect(allocate(10, [1, 1, 1])).toEqual(allocate(10, [1, 1, 1]));
  });
  it("rejects zero weights with a non-zero total", () => {
    expect(() => allocate(5, [0, 0])).toThrow();
  });
});

describe("parseMoney", () => {
  it.each([
    ["12.34", 1234],
    ["$1,234.56", 123456],
    ["1.234,56", 123456],
    ["€12", 1200],
    ["(10.00)", -1000],
    ["-3.5", -350],
    ["  8 ", 800],
  ])("parses %s", (input, expected) => {
    expect(parseMoney(input)).toBe(expected);
  });
  it("parses zero-decimal currencies", () => {
    expect(parseMoney("1500", { minorUnits: 0 })).toBe(1500);
    expect(parseMoney("1500.4", { minorUnits: 0 })).toBe(1500);
  });
  it("returns null for junk", () => {
    expect(parseMoney("abc")).toBeNull();
    expect(parseMoney("")).toBeNull();
  });
});

describe("convertMinor", () => {
  it("converts with rate and rounding", () => {
    expect(convertMinor(1000, 0.92)).toBe(920);
    expect(convertMinor(1000, 1.0)).toBe(1000);
  });
  it("respects differing minor units", () => {
    // 10.00 USD -> JPY (0 decimals) at 150
    expect(convertMinor(1000, 150, { fromMinorUnits: 2, toMinorUnits: 0 })).toBe(1500);
  });
});

describe("formatting", () => {
  it("formats currency", () => {
    expect(formatMoney(123456, "USD")).toBe("$1,234.56");
    expect(formatMoney(1500, "JPY", { minorUnits: 0 })).toBe("¥1,500");
  });
  it("rounds half away from zero", () => {
    expect(roundMinor(2.5)).toBe(3);
    expect(roundMinor(-2.5)).toBe(-3);
  });
});
