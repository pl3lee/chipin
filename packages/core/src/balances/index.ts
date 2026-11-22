import { and, eq, inArray, isNull } from "drizzle-orm";
import type { MemberRef, TransferDTO } from "@chipin/contracts";
import { expensePayers, expenseShares, expenses, groups, settlements, type Group } from "@chipin/db";
import {
  computeNetBalances,
  computePairwiseDebts,
  convertMinor,
  minorUnitsFor,
  simplifyDebts,
  type DebtEdge,
  type LedgerExpense,
  type LedgerSettlement,
} from "@chipin/domain";
import type { RequestContext } from "../auth/types";
import { getDb } from "../db";
import { getRate } from "../fx";
import { groupIdsForUser, loadGroup, loadGroupMembers, requireMembership, toMemberRef } from "../expenses/access";
import { q, type Executor } from "../expenses/shared";

export interface BalanceMemberDTO extends MemberRef {
  /** Positive means this member is owed money, negative means they owe. */
  amountMinor: number;
  /** Set for guests, whose member ids are only meaningful inside one group. */
  groupId?: string | null;
}

export interface BalanceGroupDTO {
  groupId: string;
  name: string;
  emoji: string;
  currency: string;
  members: BalanceMemberDTO[];
  transfers: TransferDTO[];
}

export interface BalancesDTO {
  currency: string;
  members: BalanceMemberDTO[];
  transfers: TransferDTO[];
  groups: BalanceGroupDTO[];
}

export interface LedgerData {
  expenses: LedgerExpense[];
  settlements: LedgerSettlement[];
}

export interface RollUp {
  net: Map<string, number>;
  debts: DebtEdge[];
  transfers: DebtEdge[];
}

/**
 * Pure balance roll-up: per-member net, raw pairwise debts, and the suggested plan.
 * Exact duplicate of what the endpoints return, so it is cheap to test.
 */
export function rollUpBalances(input: LedgerData & { simplify: boolean }): RollUp {
  const net = computeNetBalances(input.expenses, input.settlements);
  const debts = computePairwiseDebts(input.expenses, input.settlements);
  const transfers = input.simplify
    ? simplifyDebts(net)
    : debts.map((debt) => ({ from: debt.from, to: debt.to, amount: debt.amount }));
  return { net, debts, transfers };
}

export function toTransferDTOs(transfers: readonly DebtEdge[], currency: string): TransferDTO[] {
  return transfers.map((transfer) => ({
    fromMemberId: transfer.from,
    toMemberId: transfer.to,
    amountMinor: transfer.amount,
    currency,
  }));
}

/** Load the raw ledger for one group: non-deleted expenses with payers/shares, and settlements. */
export async function loadGroupLedger(executor: Executor, groupId: string): Promise<LedgerData> {
  const db = q(executor);
  const expenseRows = await db
    .select({ id: expenses.id })
    .from(expenses)
    .where(and(eq(expenses.groupId, groupId), isNull(expenses.deletedAt)));
  const expenseIds = expenseRows.map((row) => row.id);
  const [payerRows, shareRows, settlementRows] = await Promise.all([
    expenseIds.length > 0
      ? db.select().from(expensePayers).where(inArray(expensePayers.expenseId, expenseIds))
      : Promise.resolve([]),
    expenseIds.length > 0
      ? db.select().from(expenseShares).where(inArray(expenseShares.expenseId, expenseIds))
      : Promise.resolve([]),
    db
      .select()
      .from(settlements)
      .where(and(eq(settlements.groupId, groupId), isNull(settlements.deletedAt))),
  ]);

  return {
    expenses: expenseIds.map((id) => ({
      id,
      payers: payerRows
        .filter((payer) => payer.expenseId === id)
        .map((payer) => ({ memberId: payer.memberId, amount: Number(payer.amountMinor) })),
      shares: shareRows
        .filter((share) => share.expenseId === id)
        .map((share) => ({ memberId: share.memberId, amount: Number(share.amountMinor) })),
    })),
    settlements: settlementRows.map((row) => ({
      id: row.id,
      fromMemberId: row.fromMemberId,
      toMemberId: row.toMemberId,
      amount: Number(row.amountMinor),
    })),
  };
}

async function buildGroupView(executor: Executor, group: Group): Promise<BalanceGroupDTO> {
  const [ledger, members] = await Promise.all([
    loadGroupLedger(executor, group.id),
    loadGroupMembers(executor, group.id),
  ]);
  const rollUp = rollUpBalances({ ...ledger, simplify: group.simplifyDebts });
  const memberDtos: BalanceMemberDTO[] = members.map((member) => ({
    ...toMemberRef(member),
    amountMinor: rollUp.net.get(member.memberId) ?? 0,
    groupId: group.id,
  }));
  return {
    groupId: group.id,
    name: group.name,
    emoji: group.emoji,
    currency: group.currency,
    members: memberDtos,
    transfers: toTransferDTOs(rollUp.transfers, group.currency),
  };
}

/**
 * GET /api/balances?groupId=
 *
 * With a groupId: that group's members, their net position and the settle-up plan.
 * Without: every group the actor belongs to, plus a global view converted into the actor's default
 * currency. In the global view registered people are keyed by userId (so the same friend merges
 * across groups) and guests by "groupId:memberId" because member ids are group-scoped.
 */
export async function getBalances(
  actor: RequestContext,
  options: { groupId?: string | null } = {},
): Promise<BalancesDTO> {
  const db = getDb();
  if (options.groupId) {
    await requireMembership(db, options.groupId, actor.userId);
    const group = await loadGroup(db, options.groupId);
    const view = await buildGroupView(db, group);
    return { currency: group.currency, members: view.members, transfers: view.transfers, groups: [view] };
  }

  const groupIds = await groupIdsForUser(db, actor.userId);
  const groupRows =
    groupIds.length > 0 ? await db.select().from(groups).where(inArray(groups.id, groupIds)) : [];
  const views = await Promise.all(groupRows.map((group) => buildGroupView(db, group)));

  const currency = actor.user.defaultCurrency.toUpperCase();
  const currencies = Array.from(new Set(groupRows.map((group) => group.currency.toUpperCase()))).filter(
    (code) => code !== currency,
  );
  const rateEntries = await Promise.all(
    currencies.map(async (code) => [code, await getRate(code, currency)] as const),
  );
  const rates = new Map<string, number>(rateEntries);

  const aggregated = new Map<string, { ref: MemberRef; amountMinor: number; groupId: string | null }>();
  for (const view of views) {
    const group = groupRows.find((row) => row.id === view.groupId);
    if (!group) continue;
    const rate = group.currency.toUpperCase() === currency ? 1 : (rates.get(group.currency.toUpperCase()) ?? 1);
    for (const member of view.members) {
      const key = member.userId ? `user:${member.userId}` : `guest:${view.groupId}:${member.memberId}`;
      const converted = convertMinor(member.amountMinor, rate, {
        fromMinorUnits: minorUnitsFor(group.currency),
        toMinorUnits: minorUnitsFor(currency),
      });
      const existing = aggregated.get(key);
      if (existing) {
        existing.amountMinor += converted;
      } else {
        aggregated.set(key, {
          ref: {
            memberId: member.userId ?? `${view.groupId}:${member.memberId}`,
            userId: member.userId,
            name: member.name,
            avatarColor: member.avatarColor,
            avatarUrl: member.avatarUrl,
            isGhost: member.isGhost,
          },
          amountMinor: converted,
          groupId: member.userId ? null : view.groupId,
        });
      }
    }
  }

  const members: BalanceMemberDTO[] = Array.from(aggregated.values())
    .map((entry) => ({
      ...entry.ref,
      amountMinor: entry.amountMinor,
      groupId: entry.groupId,
    }))
    // The signed-in user's own row is useful ("you are owed"), so keep everyone with a position.
    .sort((a, b) => Math.abs(b.amountMinor) - Math.abs(a.amountMinor));

  const netMap = new Map<string, number>(members.map((member) => [member.memberId, member.amountMinor]));
  const transfers = toTransferDTOs(simplifyDebts(netMap), currency);

  return { currency, members, transfers, groups: views };
}
