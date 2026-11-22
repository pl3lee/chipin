import { describe, expect, it } from "vitest";
import { simplifyDebts } from "@chipin/domain";
import { rollUpBalances, toTransferDTOs } from "@chipin/core/balances";

const expenses = [
  {
    id: "e1",
    payers: [{ memberId: "m1", amount: 1000 }],
    shares: [
      { memberId: "m1", amount: 500 },
      { memberId: "m2", amount: 500 },
    ],
  },
  {
    id: "e2",
    payers: [{ memberId: "m2", amount: 400 }],
    shares: [
      { memberId: "m1", amount: 200 },
      { memberId: "m2", amount: 200 },
    ],
  },
];

describe("balance roll-up", () => {
  it("nets payers minus shares and applies settlements", () => {
    const { net } = rollUpBalances({
      expenses,
      settlements: [{ fromMemberId: "m2", toMemberId: "m1", amount: 100 }],
      simplify: true,
    });
    expect(net.get("m1")).toBe(200);
    expect(net.get("m2")).toBe(-200);
    expect(Array.from(net.values()).reduce((a, b) => a + b, 0)).toBe(0);
  });

  it("simplifies debts into a single transfer", () => {
    const { transfers } = rollUpBalances({ expenses, settlements: [], simplify: true });
    expect(transfers).toEqual([{ from: "m2", to: "m1", amount: 300 }]);
    expect(toTransferDTOs(transfers, "USD")).toEqual([
      { fromMemberId: "m2", toMemberId: "m1", amountMinor: 300, currency: "USD" },
    ]);
  });

  it("keeps raw pairwise debts when simplifying is off", () => {
    const { transfers, debts } = rollUpBalances({ expenses, settlements: [], simplify: false });
    expect(transfers).toEqual(debts.map((debt) => ({ from: debt.from, to: debt.to, amount: debt.amount })));
    expect(debts.length).toBeGreaterThanOrEqual(1);
    expect(debts.every((debt) => debt.amount > 0)).toBe(true);
  });

  it("reduces a three-way circle to two transfers", () => {
    const net = new Map([
      ["a", 500],
      ["b", 300],
      ["c", -800],
    ]);
    const transfers = simplifyDebts(net);
    expect(transfers).toEqual([
      { from: "c", to: "a", amount: 500 },
      { from: "c", to: "b", amount: 300 },
    ]);
  });
});
