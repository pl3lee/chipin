import { describe, expect, it } from "vitest";
import { computeNetBalances, computePairwiseDebts, simplifyDebts } from "../src/index";

const dinner = {
  id: "e1",
  payers: [{ memberId: "alice", amount: 9000 }],
  shares: [
    { memberId: "alice", amount: 3000 },
    { memberId: "bob", amount: 3000 },
    { memberId: "carol", amount: 3000 },
  ],
};

describe("computeNetBalances", () => {
  it("nets paid minus owed", () => {
    const net = computeNetBalances([dinner]);
    expect(net.get("alice")).toBe(6000);
    expect(net.get("bob")).toBe(-3000);
    expect(net.get("carol")).toBe(-3000);
  });

  it("applies settlements", () => {
    const net = computeNetBalances([dinner], [{ fromMemberId: "bob", toMemberId: "alice", amount: 3000 }]);
    expect(net.get("bob")).toBe(0);
    expect(net.get("alice")).toBe(3000);
  });

  it("rejects unbalanced expenses", () => {
    expect(() =>
      computeNetBalances([{ payers: [{ memberId: "a", amount: 100 }], shares: [{ memberId: "b", amount: 90 }] }]),
    ).toThrow(/unbalanced/);
  });

  it("supports multiple payers", () => {
    const net = computeNetBalances([
      {
        payers: [
          { memberId: "alice", amount: 6000 },
          { memberId: "bob", amount: 3000 },
        ],
        shares: [
          { memberId: "alice", amount: 3000 },
          { memberId: "bob", amount: 3000 },
          { memberId: "carol", amount: 3000 },
        ],
      },
    ]);
    expect(net.get("alice")).toBe(3000);
    expect(net.get("bob")).toBe(0);
    expect(net.get("carol")).toBe(-3000);
  });
});

describe("computePairwiseDebts", () => {
  it("points each participant at the payer", () => {
    const edges = computePairwiseDebts([dinner]);
    expect(edges).toEqual(
      expect.arrayContaining([
        { from: "bob", to: "alice", amount: 3000 },
        { from: "carol", to: "alice", amount: 3000 },
      ]),
    );
    expect(edges).toHaveLength(2);
  });

  it("nets opposing debts", () => {
    const edges = computePairwiseDebts([
      { payers: [{ memberId: "a", amount: 1000 }], shares: [{ memberId: "a", amount: 500 }, { memberId: "b", amount: 500 }] },
      { payers: [{ memberId: "b", amount: 1000 }], shares: [{ memberId: "a", amount: 500 }, { memberId: "b", amount: 500 }] },
    ]);
    expect(edges).toEqual([]);
  });
});

describe("simplifyDebts", () => {
  it("collapses a cycle into one transfer", () => {
    const net = new Map([
      ["a", 500],
      ["b", 0],
      ["c", -500],
    ]);
    expect(simplifyDebts(net)).toEqual([{ from: "c", to: "a", amount: 500 }]);
  });

  it("never produces more than n-1 transfers", () => {
    const net = new Map([
      ["a", 1000],
      ["b", 1000],
      ["c", -500],
      ["d", -700],
      ["e", -800],
    ]);
    const transfers = simplifyDebts(net);
    expect(transfers.length).toBeLessThanOrEqual(4);
    // conservation: every node's net is respected
    const settled = new Map<string, number>();
    for (const t of transfers) {
      settled.set(t.from, (settled.get(t.from) ?? 0) + t.amount);
      settled.set(t.to, (settled.get(t.to) ?? 0) - t.amount);
    }
    for (const [id, value] of net) {
      expect((settled.get(id) ?? 0) + value).toBe(0);
    }
  });

  it("ignores settled members", () => {
    expect(simplifyDebts(new Map([["a", 0], ["b", 0]]))).toEqual([]);
  });
});
