import { computePairwiseDebts } from "@chipin/domain";
import { buildGroupLedger, type GroupLedgerRows } from "../groups/balances";

/**
 * Per-friend balance: the pairwise position between two members, summed over every group
 * they share. Pairwise (not the group net) is the right measure — a friend can owe you in
 * one group while the group as a whole nets to something else.
 */

export interface FriendPairLedger {
  groupId: string;
  currency: string;
  myMemberId: string;
  theirMemberId: string;
  rows: GroupLedgerRows;
}

export interface FriendBalance {
  currency: string;
  balanceMinor: number;
}

/** Positive means the friend owes you; negative means you owe the friend. */
export function computeFriendBalance(pairs: readonly FriendPairLedger[]): FriendBalance {
  const totals = new Map<string, number>();
  const counts = new Map<string, number>();

  for (const pair of pairs) {
    let mine = 0;
    try {
      const ledger = buildGroupLedger(pair.rows);
      const edges = computePairwiseDebts(ledger.expenses, ledger.settlements);
      for (const edge of edges) {
        if (edge.from === pair.myMemberId && edge.to === pair.theirMemberId) mine -= edge.amount;
        else if (edge.from === pair.theirMemberId && edge.to === pair.myMemberId) mine += edge.amount;
      }
    } catch {
      mine = 0;
    }
    totals.set(pair.currency, (totals.get(pair.currency) ?? 0) + mine);
    counts.set(pair.currency, (counts.get(pair.currency) ?? 0) + 1);
  }

  // Most shared groups wins; ties break on the larger absolute position. Mixed-currency
  // friendships (Pro) therefore report the currency that dominates the relationship.
  let best: FriendBalance = { currency: "USD", balanceMinor: 0 };
  let bestScore = -1;
  for (const [currency, balanceMinor] of totals) {
    const score = (counts.get(currency) ?? 0) * 1_000_000_000_000 + Math.abs(balanceMinor);
    if (score > bestScore) {
      bestScore = score;
      best = { currency, balanceMinor };
    }
  }
  return best;
}
