import type { TransferDTO } from "@chipin/contracts";
import {
  allocate,
  computeNetBalances,
  computePairwiseDebts,
  simplifyDebts,
  type DebtEdge,
  type LedgerExpense,
  type LedgerSettlement,
} from "@chipin/domain";

/**
 * Pure balance roll-up for a group. No I/O: the repo hands in rows, this turns them into
 * the numbers the API returns. Keeping it pure is what makes the maths unit-testable.
 */

export interface ExpenseInfoRow {
  id: string;
  groupId: string | null;
  amountMinor: number;
  baseAmountMinor: number;
  currency: string;
  spentAt: Date;
}

export interface PayerRow {
  expenseId: string;
  groupId: string | null;
  memberId: string;
  amountMinor: number;
}

export interface ShareRow {
  expenseId: string;
  groupId: string | null;
  memberId: string;
  amountMinor: number;
}

export interface SettlementLedgerRow {
  id: string;
  groupId: string | null;
  fromMemberId: string;
  toMemberId: string;
  amountMinor: number;
  baseAmountMinor: number;
}

export interface GroupLedgerRows {
  expenses: ExpenseInfoRow[];
  payers: PayerRow[];
  shares: ShareRow[];
  settlements: SettlementLedgerRow[];
}

export function rowsForGroup(rows: GroupLedgerRows, groupId: string): GroupLedgerRows {
  return {
    expenses: rows.expenses.filter((row) => row.groupId === groupId),
    payers: rows.payers.filter((row) => row.groupId === groupId),
    shares: rows.shares.filter((row) => row.groupId === groupId),
    settlements: rows.settlements.filter((row) => row.groupId === groupId),
  };
}

/**
 * Re-expresses payers/shares in the group currency. When the expense is already in the
 * group currency this is a no-op; otherwise the base amount is allocated proportionally so
 * the ledger still balances to the cent.
 */
export function scaleRowsTo(rows: readonly { memberId: string; amountMinor: number }[], targetMinor: number): {
  memberId: string;
  amount: number;
}[] {
  if (rows.length === 0) return [];
  const total = rows.reduce((sum, row) => sum + row.amountMinor, 0);
  if (total === targetMinor) return rows.map((row) => ({ memberId: row.memberId, amount: row.amountMinor }));
  if (total === 0) {
    const even = allocate(targetMinor, rows.map(() => 1));
    return rows.map((row, index) => ({ memberId: row.memberId, amount: even[index] ?? 0 }));
  }
  const scaled = allocate(targetMinor, rows.map((row) => row.amountMinor));
  return rows.map((row, index) => ({ memberId: row.memberId, amount: scaled[index] ?? 0 }));
}

export interface BuiltLedger {
  expenses: LedgerExpense[];
  settlements: LedgerSettlement[];
}

/** Ledger rows in the shape @chipin/domain expects, denominated in the group currency. */
export function buildGroupLedger(rows: GroupLedgerRows): BuiltLedger {
  const payersByExpense = new Map<string, PayerRow[]>();
  const sharesByExpense = new Map<string, ShareRow[]>();
  for (const row of rows.payers) {
    const list = payersByExpense.get(row.expenseId) ?? [];
    list.push(row);
    payersByExpense.set(row.expenseId, list);
  }
  for (const row of rows.shares) {
    const list = sharesByExpense.get(row.expenseId) ?? [];
    list.push(row);
    sharesByExpense.set(row.expenseId, list);
  }

  const expenses: LedgerExpense[] = [];
  for (const expense of rows.expenses) {
    const payers = payersByExpense.get(expense.id) ?? [];
    const shares = sharesByExpense.get(expense.id) ?? [];
    if (payers.length === 0 || shares.length === 0) continue;
    const target = expense.baseAmountMinor || expense.amountMinor;
    expenses.push({
      id: expense.id,
      payers: scaleRowsTo(payers, target),
      shares: scaleRowsTo(shares, target),
    });
  }

  return {
    expenses,
    settlements: rows.settlements.map((row) => ({
      id: row.id,
      fromMemberId: row.fromMemberId,
      toMemberId: row.toMemberId,
      amount: row.baseAmountMinor || row.amountMinor,
    })),
  };
}

export interface GroupBalanceDTO {
  memberId: string;
  amountMinor: number;
  currency: string;
}

export interface GroupTotalsDTO {
  totalMinor: number;
  thisMonthMinor: number;
  currency: string;
  expenseCount: number;
}

export interface GroupBalanceResult {
  balances: GroupBalanceDTO[];
  myBalanceMinor: number;
  suggestedSettlements: TransferDTO[];
  totals: GroupTotalsDTO;
}

export function monthKeyUTC(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export interface BuildGroupBalancesInput extends GroupLedgerRows {
  currency: string;
  myMemberId: string;
  simplifyDebts: boolean;
  /** Injectable for deterministic tests. */
  now?: Date;
}

export function buildGroupBalances(input: BuildGroupBalancesInput): GroupBalanceResult {
  const ledger = buildGroupLedger(input);
  const net = computeNetBalances(ledger.expenses, ledger.settlements);

  const balances = [...net.entries()]
    .map(([memberId, amountMinor]) => ({ memberId, amountMinor, currency: input.currency }))
    .sort((a, b) => b.amountMinor - a.amountMinor || a.memberId.localeCompare(b.memberId));

  let transfers: DebtEdge[] = [];
  try {
    transfers = input.simplifyDebts
      ? simplifyDebts(net)
      : computePairwiseDebts(ledger.expenses, ledger.settlements);
  } catch {
    // A corrupt (unbalanced) expense must not take the whole group page down.
    transfers = [];
  }

  const now = input.now ?? new Date();
  const monthPrefix = monthKeyUTC(now);
  let totalMinor = 0;
  let thisMonthMinor = 0;
  for (const expense of input.expenses) {
    totalMinor += expense.baseAmountMinor || expense.amountMinor;
    if (monthKeyUTC(expense.spentAt) === monthPrefix) {
      thisMonthMinor += expense.baseAmountMinor || expense.amountMinor;
    }
  }

  return {
    balances,
    myBalanceMinor: net.get(input.myMemberId) ?? 0,
    suggestedSettlements: transfers.map((transfer) => ({
      fromMemberId: transfer.from,
      toMemberId: transfer.to,
      amountMinor: transfer.amount,
      currency: input.currency,
    })),
    totals: { totalMinor, thisMonthMinor, currency: input.currency, expenseCount: input.expenses.length },
  };
}
