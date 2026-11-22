import type { User } from "@chipin/db";
import { expensePayers, expenseShares, expenses, groupMembers, groups, settlements, users } from "@chipin/db";
import { and, eq, inArray, isNull, or } from "drizzle-orm";
import { getDb } from "../db";

/**
 * Full-account export ("give me everything you hold about me"). Pro-only by entitlement.
 * Reads across modules; owns nothing here, so every query is a plain SELECT.
 */

export interface AccountExport {
  exportedAt: string;
  profile: Record<string, unknown>;
  groups: Record<string, unknown>[];
  expenses: Record<string, unknown>[];
  settlements: Record<string, unknown>[];
}

export async function loadAccountExport(user: User): Promise<AccountExport> {
  const db = getDb();
  const memberships = await db
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, user.id), isNull(groupMembers.leftAt)));
  const groupIds = [...new Set(memberships.map((row) => row.groupId))];

  const groupRows = groupIds.length
    ? await db.select().from(groups).where(inArray(groups.id, groupIds)).orderBy(groups.createdAt)
    : [];
  const memberRows = groupIds.length
    ? await db
        .select({
          groupId: groupMembers.groupId,
          role: groupMembers.role,
          displayName: groupMembers.displayName,
          guestName: groupMembers.guestName,
          invitedEmail: groupMembers.invitedEmail,
          joinedAt: groupMembers.joinedAt,
          leftAt: groupMembers.leftAt,
          memberId: groupMembers.id,
          userId: groupMembers.userId,
          name: users.name,
          email: users.email,
        })
        .from(groupMembers)
        .leftJoin(users, eq(users.id, groupMembers.userId))
        .where(inArray(groupMembers.groupId, groupIds))
        .orderBy(groupMembers.joinedAt)
    : [];

  const expenseRows = await db
    .select()
    .from(expenses)
    .where(
      and(
        isNull(expenses.deletedAt),
        groupIds.length
          ? or(inArray(expenses.groupId, groupIds), eq(expenses.createdBy, user.id))
          : eq(expenses.createdBy, user.id),
      ),
    )
    .orderBy(expenses.spentAt);
  const expenseIds = expenseRows.map((row) => row.id);
  const payerRows = expenseIds.length
    ? await db.select().from(expensePayers).where(inArray(expensePayers.expenseId, expenseIds))
    : [];
  const shareRows = expenseIds.length
    ? await db.select().from(expenseShares).where(inArray(expenseShares.expenseId, expenseIds))
    : [];
  const settlementRows = groupIds.length
    ? await db.select().from(settlements).where(and(inArray(settlements.groupId, groupIds), isNull(settlements.deletedAt)))
    : [];

  const payersByExpense = new Map<string, { memberId: string; amountMinor: number }[]>();
  for (const row of payerRows) {
    const list = payersByExpense.get(row.expenseId) ?? [];
    list.push({ memberId: row.memberId, amountMinor: row.amountMinor });
    payersByExpense.set(row.expenseId, list);
  }
  const sharesByExpense = new Map<string, { memberId: string; amountMinor: number; weight: string }[]>();
  for (const row of shareRows) {
    const list = sharesByExpense.get(row.expenseId) ?? [];
    list.push({ memberId: row.memberId, amountMinor: row.amountMinor, weight: row.weight });
    sharesByExpense.set(row.expenseId, list);
  }

  const profile = {
    id: user.id,
    name: user.name,
    username: user.username,
    email: user.email,
    emailVerifiedAt: user.emailVerifiedAt?.toISOString() ?? null,
    avatarColor: user.avatarColor,
    avatarUrl: user.avatarUrl,
    defaultCurrency: user.defaultCurrency,
    locale: user.locale,
    timezone: user.timezone,
    plan: user.plan,
    proSince: user.proSince?.toISOString() ?? null,
    simplifyDebts: user.simplifyDebts,
    defaultSplitMethod: user.defaultSplitMethod,
    notificationPrefs: user.notificationPrefs,
    createdAt: user.createdAt.toISOString(),
  };

  return {
    exportedAt: new Date().toISOString(),
    profile,
    groups: groupRows.map((group) => ({
      id: group.id,
      name: group.name,
      type: group.type,
      currency: group.currency,
      emoji: group.emoji,
      coverColor: group.coverColor,
      simplifyDebts: group.simplifyDebts,
      defaultSplitMethod: group.defaultSplitMethod,
      archivedAt: group.archivedAt?.toISOString() ?? null,
      createdAt: group.createdAt.toISOString(),
      members: memberRows
        .filter((member) => member.groupId === group.id)
        .map((member) => ({
          memberId: member.memberId,
          userId: member.userId,
          name: member.displayName ?? member.name ?? member.guestName ?? member.invitedEmail,
          email: member.email ?? member.invitedEmail,
          role: member.role,
          joinedAt: member.joinedAt.toISOString(),
          leftAt: member.leftAt?.toISOString() ?? null,
        })),
    })),
    expenses: expenseRows.map((expense) => ({
      id: expense.id,
      groupId: expense.groupId,
      description: expense.description,
      amountMinor: expense.amountMinor,
      currency: expense.currency,
      fxRate: expense.fxRate,
      baseAmountMinor: expense.baseAmountMinor,
      baseCurrency: expense.baseCurrency,
      categoryId: expense.categoryId,
      spentAt: expense.spentAt.toISOString(),
      notes: expense.notes,
      reimbursable: expense.reimbursable,
      splitMethod: expense.splitMethod,
      createdBy: expense.createdBy,
      createdAt: expense.createdAt.toISOString(),
      updatedAt: expense.updatedAt.toISOString(),
      payers: payersByExpense.get(expense.id) ?? [],
      shares: sharesByExpense.get(expense.id) ?? [],
    })),
    settlements: settlementRows.map((settlement) => ({
      id: settlement.id,
      groupId: settlement.groupId,
      fromMemberId: settlement.fromMemberId,
      toMemberId: settlement.toMemberId,
      amountMinor: settlement.amountMinor,
      currency: settlement.currency,
      baseAmountMinor: settlement.baseAmountMinor,
      baseCurrency: settlement.baseCurrency,
      settledAt: settlement.settledAt.toISOString(),
      method: settlement.method,
      note: settlement.note,
      createdAt: settlement.createdAt.toISOString(),
    })),
  };
}
