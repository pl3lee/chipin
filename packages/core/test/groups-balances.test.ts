import { describe, expect, it } from "vitest";
import {
  buildGroupBalances,
  buildGroupLedger,
  monthKeyUTC,
  rowsForGroup,
  scaleRowsTo,
  type GroupLedgerRows,
} from "../src/groups/balances";

const currency = "USD";

function rows(): GroupLedgerRows {
  return {
    expenses: [
      {
        id: "e1",
        groupId: "g1",
        amountMinor: 10_000,
        baseAmountMinor: 10_000,
        currency: "USD",
        spentAt: new Date("2026-05-03T12:00:00.000Z"),
      },
      {
        id: "e2",
        groupId: "g1",
        amountMinor: 6_000,
        baseAmountMinor: 6_000,
        currency: "USD",
        spentAt: new Date("2026-04-20T12:00:00.000Z"),
      },
    ],
    payers: [
      { expenseId: "e1", groupId: "g1", memberId: "a", amountMinor: 10_000 },
      { expenseId: "e2", groupId: "g1", memberId: "b", amountMinor: 6_000 },
    ],
    shares: [
      { expenseId: "e1", groupId: "g1", memberId: "a", amountMinor: 3_334 },
      { expenseId: "e1", groupId: "g1", memberId: "b", amountMinor: 3_333 },
      { expenseId: "e1", groupId: "g1", memberId: "c", amountMinor: 3_333 },
      { expenseId: "e2", groupId: "g1", memberId: "a", amountMinor: 3_000 },
      { expenseId: "e2", groupId: "g1", memberId: "b", amountMinor: 3_000 },
    ],
    settlements: [
      { id: "s1", groupId: "g1", fromMemberId: "b", toMemberId: "a", amountMinor: 1_000, baseAmountMinor: 1_000 },
    ],
  };
}

describe("group balance roll-up", () => {
  it("nets payers (+), shares (−) and settlements", () => {
    const result = buildGroupBalances({
      ...rows(),
      currency,
      myMemberId: "b",
      simplifyDebts: true,
      now: new Date("2026-05-15T00:00:00.000Z"),
    });
    // a: +10000 −3334 −3000 −1000(settlement to a) = +2666... see below for exact figures
    const byMember = new Map(result.balances.map((balance) => [balance.memberId, balance.amountMinor]));
    expect(byMember.get("a")).toBe(10_000 - 3_334 - 3_000 - 1_000 + 0 + 0 + 0);
    // b paid 6000, owes 3333 + 3000, and sent 1000 to a
    expect(byMember.get("b")).toBe(6_000 - 3_333 - 3_000 + 1_000);
    expect(byMember.get("c")).toBe(-3_333);
    const sum = [...byMember.values()].reduce((total, value) => total + value, 0);
    expect(sum).toBe(0);
    expect(result.myBalanceMinor).toBe(byMember.get("b"));
    expect(result.balances.map((balance) => balance.currency)).toEqual([currency, currency, currency]);
    expect(result.balances[0]?.amountMinor).toBeGreaterThanOrEqual(result.balances[1]?.amountMinor ?? 0);
  });

  it("suggests the minimum number of transfers when simplifyDebts is on", () => {
    const simplified = buildGroupBalances({
      ...rows(),
      currency,
      myMemberId: "a",
      simplifyDebts: true,
      now: new Date("2026-05-15T00:00:00.000Z"),
    });
    expect(simplified.suggestedSettlements.length).toBeLessThanOrEqual(2);
    for (const transfer of simplified.suggestedSettlements) {
      expect(transfer.amountMinor).toBeGreaterThan(0);
      expect(transfer.fromMemberId).not.toBe(transfer.toMemberId);
      expect(transfer.currency).toBe(currency);
    }
    const moved = simplified.suggestedSettlements.reduce((total, transfer) => total + transfer.amountMinor, 0);
    const owed = simplified.balances.filter((b) => b.amountMinor < 0).reduce((t, b) => t + b.amountMinor, 0);
    expect(moved).toBe(-owed);
  });

  it("returns raw pairwise debts when the group has simplifyDebts off", () => {
    const raw = buildGroupBalances({
      ...rows(),
      currency,
      myMemberId: "a",
      simplifyDebts: false,
      now: new Date("2026-05-15T00:00:00.000Z"),
    });
    expect(raw.suggestedSettlements.length).toBeGreaterThan(0);
    for (const transfer of raw.suggestedSettlements) {
      expect(transfer.fromMemberId).not.toBe(transfer.toMemberId);
    }
  });

  it("totals the group and the current month", () => {
    const result = buildGroupBalances({
      ...rows(),
      currency,
      myMemberId: "a",
      simplifyDebts: true,
      now: new Date("2026-05-15T00:00:00.000Z"),
    });
    expect(result.totals).toEqual({
      totalMinor: 16_000,
      thisMonthMinor: 10_000,
      currency,
      expenseCount: 2,
    });
    expect(monthKeyUTC(new Date("2026-05-01T00:00:00.000Z"))).toBe("2026-05");
  });

  it("ignores deleted rows because the repo filters them out", () => {
    const filtered = rowsForGroup(rows(), "g1");
    filtered.expenses = filtered.expenses.filter((expense) => expense.id !== "e2");
    filtered.payers = filtered.payers.filter((row) => row.expenseId !== "e2");
    filtered.shares = filtered.shares.filter((row) => row.expenseId !== "e2");
    const result = buildGroupBalances({
      ...filtered,
      currency,
      myMemberId: "a",
      simplifyDebts: true,
      now: new Date("2026-05-15T00:00:00.000Z"),
    });
    expect(result.totals).toMatchObject({ totalMinor: 10_000, expenseCount: 1 });
  });

  it("skips expenses with no payer or share rows instead of crashing", () => {
    const broken: GroupLedgerRows = {
      expenses: [
        {
          id: "orphan",
          groupId: "g1",
          amountMinor: 5_000,
          baseAmountMinor: 5_000,
          currency: "USD",
          spentAt: new Date("2026-05-01T00:00:00.000Z"),
        },
      ],
      payers: [],
      shares: [],
      settlements: [],
    };
    const ledger = buildGroupLedger(broken);
    expect(ledger.expenses).toEqual([]);
    const result = buildGroupBalances({ ...broken, currency, myMemberId: "a", simplifyDebts: true });
    expect(result.balances).toEqual([]);
  });

  it("re-expresses a foreign-currency expense in the group currency, to the cent", () => {
    const scaled = scaleRowsTo(
      [
        { memberId: "a", amountMinor: 3_334 },
        { memberId: "b", amountMinor: 3_333 },
        { memberId: "c", amountMinor: 3_333 },
      ],
      11_111,
    );
    expect(scaled.reduce((total, row) => total + row.amount, 0)).toBe(11_111);
    expect(scaled.map((row) => row.memberId)).toEqual(["a", "b", "c"]);

    const result = buildGroupBalances({
      expenses: [
        {
          id: "fx",
          groupId: "g1",
          amountMinor: 9_000,
          baseAmountMinor: 9_900,
          currency: "EUR",
          spentAt: new Date("2026-05-09T00:00:00.000Z"),
        },
      ],
      payers: [{ expenseId: "fx", groupId: "g1", memberId: "a", amountMinor: 9_000 }],
      shares: [
        { expenseId: "fx", groupId: "g1", memberId: "a", amountMinor: 4_500 },
        { expenseId: "fx", groupId: "g1", memberId: "b", amountMinor: 4_500 },
      ],
      settlements: [],
      currency: "USD",
      myMemberId: "a",
      simplifyDebts: true,
      now: new Date("2026-05-15T00:00:00.000Z"),
    });
    const byMember = new Map(result.balances.map((balance) => [balance.memberId, balance.amountMinor]));
    expect(byMember.get("b")).toBe(-4_950);
    expect(result.totals.totalMinor).toBe(9_900);
    expect(result.totals.currency).toBe("USD");
  });

  it("filters rows per group", () => {
    const all: GroupLedgerRows = {
      expenses: [...rows().expenses, { ...rows().expenses[0]!, id: "other", groupId: "g2" }],
      payers: [...rows().payers, { expenseId: "other", groupId: "g2", memberId: "a", amountMinor: 1 }],
      shares: rows().shares,
      settlements: rows().settlements,
    };
    expect(rowsForGroup(all, "g2").expenses).toHaveLength(1);
    expect(rowsForGroup(all, "g2").payers).toHaveLength(1);
    expect(rowsForGroup(all, "g1").expenses).toHaveLength(2);
  });
});
