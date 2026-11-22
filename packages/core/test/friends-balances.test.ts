import { describe, expect, it } from "vitest";
import { computeFriendBalance, type FriendPairLedger } from "../src/friends/balances";
import type { GroupLedgerRows } from "../src/groups/balances";

function ledger(input: {
  payer: string;
  amountMinor: number;
  shares: { memberId: string; amountMinor: number }[];
  settlement?: { from: string; to: string; amountMinor: number };
}): GroupLedgerRows {
  return {
    expenses: [
      {
        id: "e1",
        groupId: "g1",
        amountMinor: input.amountMinor,
        baseAmountMinor: input.amountMinor,
        currency: "USD",
        spentAt: new Date("2026-05-01T00:00:00.000Z"),
      },
    ],
    payers: [{ expenseId: "e1", groupId: "g1", memberId: input.payer, amountMinor: input.amountMinor }],
    shares: input.shares.map((share) => ({ expenseId: "e1", groupId: "g1", ...share })),
    settlements: input.settlement
      ? [
          {
            id: "s1",
            groupId: "g1",
            fromMemberId: input.settlement.from,
            toMemberId: input.settlement.to,
            amountMinor: input.settlement.amountMinor,
            baseAmountMinor: input.settlement.amountMinor,
          },
        ]
      : [],
  };
}

describe("friend balance", () => {
  it("is positive when the friend owes me", () => {
    const pairs: FriendPairLedger[] = [
      {
        groupId: "g1",
        currency: "USD",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "me",
          amountMinor: 10_000,
          shares: [
            { memberId: "me", amountMinor: 5_000 },
            { memberId: "them", amountMinor: 5_000 },
          ],
        }),
      },
    ];
    expect(computeFriendBalance(pairs)).toEqual({ currency: "USD", balanceMinor: 5_000 });
  });

  it("is negative when I owe the friend", () => {
    const pairs: FriendPairLedger[] = [
      {
        groupId: "g1",
        currency: "USD",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "them",
          amountMinor: 8_000,
          shares: [
            { memberId: "me", amountMinor: 4_000 },
            { memberId: "them", amountMinor: 4_000 },
          ],
        }),
      },
    ];
    expect(computeFriendBalance(pairs).balanceMinor).toBe(-4_000);
  });

  it("nets settlements between the two people", () => {
    const pairs: FriendPairLedger[] = [
      {
        groupId: "g1",
        currency: "USD",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "me",
          amountMinor: 10_000,
          shares: [
            { memberId: "me", amountMinor: 5_000 },
            { memberId: "them", amountMinor: 5_000 },
          ],
          settlement: { from: "them", to: "me", amountMinor: 2_000 },
        }),
      },
    ];
    expect(computeFriendBalance(pairs).balanceMinor).toBe(3_000);
  });

  it("sums every shared group and reports the dominant currency", () => {
    const pairs: FriendPairLedger[] = [
      {
        groupId: "g1",
        currency: "USD",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "me",
          amountMinor: 2_000,
          shares: [
            { memberId: "me", amountMinor: 1_000 },
            { memberId: "them", amountMinor: 1_000 },
          ],
        }),
      },
      {
        groupId: "g2",
        currency: "USD",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "them",
          amountMinor: 6_000,
          shares: [
            { memberId: "me", amountMinor: 3_000 },
            { memberId: "them", amountMinor: 3_000 },
          ],
        }),
      },
    ];
    // group 1: +1000, group 2: −3000 → −2000
    expect(computeFriendBalance(pairs)).toEqual({ currency: "USD", balanceMinor: -2_000 });
  });

  it("keeps currencies apart instead of adding them", () => {
    const pairs: FriendPairLedger[] = [
      {
        groupId: "g1",
        currency: "USD",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "me",
          amountMinor: 2_000,
          shares: [
            { memberId: "me", amountMinor: 1_000 },
            { memberId: "them", amountMinor: 1_000 },
          ],
        }),
      },
      {
        groupId: "g2",
        currency: "EUR",
        myMemberId: "me",
        theirMemberId: "them",
        rows: ledger({
          payer: "me",
          amountMinor: 4_000,
          shares: [
            { memberId: "me", amountMinor: 2_000 },
            { memberId: "them", amountMinor: 2_000 },
          ],
        }),
      },
    ];
    const balance = computeFriendBalance(pairs);
    // Both currencies have one group; the larger position wins (EUR 2000).
    expect(balance).toEqual({ currency: "EUR", balanceMinor: 2_000 });
  });

  it("returns a zero balance for a friend with no shared groups", () => {
    expect(computeFriendBalance([])).toEqual({ currency: "USD", balanceMinor: 0 });
  });
});
