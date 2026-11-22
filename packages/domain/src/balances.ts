import { assertMinor, MoneyError } from "./money";

export interface LedgerExpense {
  id?: string;
  /** When the expense happened; used for month windows. */
  date?: Date;
  payers: readonly { memberId: string; amount: number }[];
  shares: readonly { memberId: string; amount: number }[];
}

export interface LedgerSettlement {
  id?: string;
  /** When the payment happened; used for month windows. */
  date?: Date;
  fromMemberId: string;
  toMemberId: string;
  amount: number;
}

export interface DebtEdge {
  from: string;
  to: string;
  amount: number;
}

/**
 * Net position per member: positive means the member is owed money, negative means they owe.
 * Expenses add +paid −owed; settlements move value from the payer to the receiver.
 */
export function computeNetBalances(
  expenses: readonly LedgerExpense[],
  settlements: readonly LedgerSettlement[] = [],
): Map<string, number> {
  const net = new Map<string, number>();
  const bump = (id: string, delta: number) => {
    net.set(id, (net.get(id) ?? 0) + delta);
  };

  for (const expense of expenses) {
    let paid = 0;
    let owed = 0;
    for (const payer of expense.payers) {
      assertMinor(payer.amount, "payer amount");
      paid += payer.amount;
      bump(payer.memberId, payer.amount);
    }
    for (const share of expense.shares) {
      assertMinor(share.amount, "share amount");
      owed += share.amount;
      bump(share.memberId, -share.amount);
    }
    if (paid !== owed) {
      throw new MoneyError(`expense ${expense.id ?? "?"} is unbalanced: paid ${paid}, owed ${owed}`);
    }
  }

  for (const settlement of settlements) {
    assertMinor(settlement.amount, "settlement amount");
    if (settlement.amount < 0) throw new MoneyError("settlement amount must be positive");
    if (settlement.fromMemberId === settlement.toMemberId) {
      throw new MoneyError("a settlement needs two different members");
    }
    bump(settlement.fromMemberId, settlement.amount);
    bump(settlement.toMemberId, -settlement.amount);
  }

  return net;
}

/** Raw pairwise debts (before simplification): who owes whom, for each expense. */
export function computePairwiseDebts(
  expenses: readonly LedgerExpense[],
  settlements: readonly LedgerSettlement[] = [],
): DebtEdge[] {
  const net = new Map<string, number>();
  const pairKey = (a: string, b: string) => `${a}\u0000${b}`;
  const edge = new Map<string, { from: string; to: string; amount: number }>();
  const addEdge = (from: string, to: string, amount: number) => {
    if (from === to || amount === 0) return;
    const key = pairKey(from, to);
    const existing = edge.get(key);
    if (existing) {
      existing.amount += amount;
    } else {
      edge.set(key, { from, to, amount });
    }
    net.set(from, (net.get(from) ?? 0) - amount);
    net.set(to, (net.get(to) ?? 0) + amount);
  };

  for (const expense of expenses) {
    const paidTotal = expense.payers.reduce((a, b) => a + b.amount, 0);
    const owedTotal = expense.shares.reduce((a, b) => a + b.amount, 0);
    if (paidTotal !== owedTotal) {
      throw new MoneyError(`expense ${expense.id ?? "?"} is unbalanced`);
    }
    if (paidTotal === 0) continue;
    for (const share of expense.shares) {
      const contributors = expense.payers.filter((p) => p.memberId !== share.memberId);
      for (const payer of contributors) {
        const otherPayers = expense.payers.filter((p) => p.memberId !== share.memberId);
        const denominator = otherPayers.reduce((a, b) => a + b.amount, 0) || paidTotal;
        const portion = Math.round((share.amount * payer.amount) / denominator);
        if (portion !== 0) addEdge(share.memberId, payer.memberId, portion);
      }
    }
  }

  for (const settlement of settlements) {
    addEdge(settlement.toMemberId, settlement.fromMemberId, settlement.amount);
  }

  // Cancel opposing edges so a pair shows a single direction.
  const out: DebtEdge[] = [];
  const seen = new Set<string>();
  for (const e of edge.values()) {
    if (seen.has(pairKey(e.to, e.from))) continue;
    seen.add(pairKey(e.from, e.to));
    const reverse = edge.get(pairKey(e.to, e.from));
    const amount = e.amount - (reverse?.amount ?? 0);
    if (amount > 0) out.push({ from: e.from, to: e.to, amount });
    else if (amount < 0) out.push({ from: e.to, to: e.from, amount: -amount });
  }
  return out.filter((e) => e.amount !== 0).sort((a, b) => b.amount - a.amount);
}

/**
 * Minimum-cash-flow: greedily match the largest debtor with the largest creditor.
 * Produces at most n−1 transfers and is exact (sums to the same net positions).
 */
export function simplifyDebts(netBalances: ReadonlyMap<string, number>): DebtEdge[] {
  const debtors: { id: string; amount: number }[] = [];
  const creditors: { id: string; amount: number }[] = [];
  for (const [id, raw] of netBalances) {
    if (!Number.isSafeInteger(raw)) throw new MoneyError(`non-integer balance for ${id}`);
    if (raw < 0) debtors.push({ id, amount: -raw });
    else if (raw > 0) creditors.push({ id, amount: raw });
  }
  debtors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  creditors.sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

  const transfers: DebtEdge[] = [];
  let di = 0;
  let ci = 0;
  while (di < debtors.length && ci < creditors.length) {
    const debtor = debtors[di]!;
    const creditor = creditors[ci]!;
    const amount = Math.min(debtor.amount, creditor.amount);
    if (amount > 0) transfers.push({ from: debtor.id, to: creditor.id, amount });
    debtor.amount -= amount;
    creditor.amount -= amount;
    if (debtor.amount === 0) di += 1;
    if (creditor.amount === 0) ci += 1;
  }
  return transfers.sort((a, b) => b.amount - a.amount);
}
