import { describe, expect, it } from "vitest";
import { expenseLimitError, normalizeExpense } from "@chipin/core/expenses";

const memberIds = new Set(["m1", "m2", "m3"]);

function base(overrides: Partial<Parameters<typeof normalizeExpense>[0]> = {}) {
  return {
    amountMinor: 1000,
    splitMethod: "equal" as const,
    payers: [
      { memberId: "m1", amountMinor: 1000 },
      { memberId: "m2", amountMinor: 0 },
    ],
    shares: [{ memberId: "m1" }, { memberId: "m2" }],
    memberIds,
    ...overrides,
  };
}

describe("expense validation", () => {
  it("rejects payers that do not add up to the total", () => {
    expect(() =>
      normalizeExpense(
        base({
          payers: [{ memberId: "m1", amountMinor: 600 }],
        }),
      ),
    ).toThrowError(/payer amounts must total 1000, got 600/);
  });

  it("splits equally and assigns the rounding remainder deterministically", () => {
    const result = normalizeExpense(base({ amountMinor: 1000, shares: [{ memberId: "m1" }, { memberId: "m2" }, { memberId: "m3" }] }));
    const amounts = result.shares.map((share) => share.amountMinor);
    expect(amounts.reduce((a, b) => a + b, 0)).toBe(1000);
    expect(amounts).toEqual([334, 333, 333]);
  });

  it("rejects members that are not in the group", () => {
    expect(() =>
      normalizeExpense(base({ shares: [{ memberId: "m1" }, { memberId: "outsider" }] })),
    ).toThrowError(/must be an active member of this group/);
  });

  it("rejects an itemized payload whose items do not total the expense", () => {
    expect(() =>
      normalizeExpense(
        base({
          splitMethod: "itemized",
          shares: [],
          items: [
            { name: "Pizza", amountMinor: 600, sharedBy: ["m1"] },
            { name: "Salad", amountMinor: 300, sharedBy: ["m2"] },
          ],
        }),
      ),
    ).toThrowError(/Line items must add up to 1000/);
  });

  it("derives itemized shares from the line items", () => {
    const result = normalizeExpense(
      base({
        splitMethod: "itemized",
        shares: [],
        items: [
          { name: "Pizza", amountMinor: 600, sharedBy: ["m1"] },
          { name: "Salad", amountMinor: 400, sharedBy: ["m1", "m2"] },
        ],
      }),
    );
    expect(result.shares).toEqual([
      { memberId: "m1", amountMinor: 800, weight: 800, checked: true },
      { memberId: "m2", amountMinor: 200, weight: 200, checked: true },
    ]);
    expect(result.items[1]?.perMemberMinor).toEqual({ m1: 200, m2: 200 });
  });

  it("requires exact splits to total the expense", () => {
    expect(() =>
      normalizeExpense(
        base({
          splitMethod: "exact",
          shares: [
            { memberId: "m1", amountMinor: 500 },
            { memberId: "m2", amountMinor: 400 },
          ],
        }),
      ),
    ).toThrowError(/exact splits must total 1000/);
  });

  it("resolves percentage splits in basis points", () => {
    const result = normalizeExpense(
      base({
        splitMethod: "percent",
        shares: [
          { memberId: "m1", weight: 33.33 },
          { memberId: "m2", weight: 66.67 },
        ],
      }),
    );
    expect(result.shares.map((share) => share.amountMinor)).toEqual([333, 667]);
  });

  it("enforces the free daily expense limit and lifts it for Pro", () => {
    const limited = expenseLimitError("free", 15);
    expect(limited?.code).toBe("pro_required");
    expect(limited?.status).toBe(402);
    expect(expenseLimitError("free", 14)).toBeNull();
    expect(expenseLimitError("pro", 9999)).toBeNull();
  });
});
