import type { Group, GroupMember, User } from "@chipin/db";
import {
  activityEvents,
  expenseItemShares,
  expenseItems,
  expensePayers,
  expenseShares,
  expenses,
  groupInvites,
  groupMembers,
  groups,
  settlements,
  users,
} from "@chipin/db";
import { and, asc, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { getDb } from "../db";
import type {
  ExpenseInfoRow,
  GroupLedgerRows,
  PayerRow,
  SettlementLedgerRow,
  ShareRow,
} from "./balances";

/** Group persistence: groups, members, invites and the balance reads they need. */

export type MemberRole = "owner" | "admin" | "member";

export type GroupInvite = typeof groupInvites.$inferSelect;

export interface MemberWithUser {
  member: GroupMember;
  user: User | null;
}

export async function findGroup(groupId: string): Promise<Group | null> {
  const db = getDb();
  const [row] = await db.select().from(groups).where(eq(groups.id, groupId)).limit(1);
  return row ?? null;
}

export async function findMembership(input: {
  groupId: string;
  userId: string;
  includeLeft?: boolean;
}): Promise<GroupMember | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.groupId, input.groupId),
        eq(groupMembers.userId, input.userId),
        input.includeLeft ? undefined : isNull(groupMembers.leftAt),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function findGroupForMember(groupId: string, userId: string): Promise<{ group: Group; member: GroupMember } | null> {
  const db = getDb();
  const [row] = await db
    .select({ group: groups, member: groupMembers })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)))
    .limit(1);
  return row ?? null;
}

export async function listGroupsForUser(userId: string): Promise<{ group: Group; member: GroupMember }[]> {
  const db = getDb();
  return db
    .select({ group: groups, member: groupMembers })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)))
    .orderBy(sql`${groups.archivedAt} asc nulls first`, desc(groups.updatedAt));
}

export async function activeMemberCounts(groupIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (groupIds.length === 0) return out;
  const db = getDb();
  const rows = await db
    .select({ groupId: groupMembers.groupId, total: sql<number>`count(*)::int` })
    .from(groupMembers)
    .where(and(inArray(groupMembers.groupId, [...groupIds]), isNull(groupMembers.leftAt)))
    .groupBy(groupMembers.groupId);
  for (const row of rows) out.set(row.groupId, row.total);
  return out;
}

export async function listMembers(groupId: string, options: { includeLeft?: boolean } = {}): Promise<MemberWithUser[]> {
  const db = getDb();
  return db
    .select({ member: groupMembers, user: users })
    .from(groupMembers)
    .leftJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), options.includeLeft ? undefined : isNull(groupMembers.leftAt)))
    .orderBy(asc(groupMembers.joinedAt));
}

export async function findMember(groupId: string, memberId: string): Promise<MemberWithUser | null> {
  const db = getDb();
  const [row] = await db
    .select({ member: groupMembers, user: users })
    .from(groupMembers)
    .leftJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.id, memberId)))
    .limit(1);
  return row ?? null;
}

export async function findMemberByInvitedEmail(groupId: string, email: string): Promise<GroupMember | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(groupMembers)
    .where(
      and(
        eq(groupMembers.groupId, groupId),
        isNull(groupMembers.userId),
        sql`lower(${groupMembers.invitedEmail}) = ${email.trim().toLowerCase()}`,
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function findGroupOwner(groupId: string): Promise<MemberWithUser | null> {
  const db = getDb();
  const [row] = await db
    .select({ member: groupMembers, user: users })
    .from(groupMembers)
    .leftJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.role, "owner"), isNull(groupMembers.leftAt)))
    .limit(1);
  return row ?? null;
}

export async function insertMember(input: {
  groupId: string;
  userId?: string | null;
  guestName?: string | null;
  invitedEmail?: string | null;
  role?: MemberRole;
  displayName?: string | null;
}): Promise<GroupMember> {
  const db = getDb();
  const [row] = await db
    .insert(groupMembers)
    .values({
      groupId: input.groupId,
      userId: input.userId ?? null,
      guestName: input.guestName ?? null,
      invitedEmail: input.invitedEmail ?? null,
      role: input.role ?? "member",
      displayName: input.displayName ?? null,
    })
    .returning();
  if (!row) throw new Error("failed to add group member");
  return row;
}

export async function updateMemberRow(
  memberId: string,
  patch: { displayName?: string | null; role?: MemberRole; leftAt?: Date | null },
): Promise<GroupMember> {
  const db = getDb();
  const [row] = await db.update(groupMembers).set(patch).where(eq(groupMembers.id, memberId)).returning();
  if (!row) throw new Error("group member not found");
  return row;
}

export async function deleteMemberRow(memberId: string): Promise<void> {
  const db = getDb();
  await db.delete(groupMembers).where(eq(groupMembers.id, memberId));
}

/** Distinct expenses + settlements a member is attached to; a member with history cannot leave. */
export async function memberLedgerUsage(memberId: string): Promise<{ expenses: number; settlements: number }> {
  const db = getDb();
  const [payerRows, shareRows, itemRows, settlementOut, settlementIn] = await Promise.all([
    db.selectDistinct({ id: expensePayers.expenseId }).from(expensePayers).where(eq(expensePayers.memberId, memberId)),
    db.selectDistinct({ id: expenseShares.expenseId }).from(expenseShares).where(eq(expenseShares.memberId, memberId)),
    db
      .selectDistinct({ id: expenseItems.expenseId })
      .from(expenseItemShares)
      .innerJoin(expenseItems, eq(expenseItems.id, expenseItemShares.itemId))
      .where(eq(expenseItemShares.memberId, memberId)),
    db.select({ id: settlements.id }).from(settlements).where(eq(settlements.fromMemberId, memberId)),
    db.select({ id: settlements.id }).from(settlements).where(eq(settlements.toMemberId, memberId)),
  ]);
  const expenseIds = new Set<string>([...payerRows, ...shareRows, ...itemRows].map((row) => row.id));
  const settlementIds = new Set<string>([...settlementOut, ...settlementIn].map((row) => row.id));
  return { expenses: expenseIds.size, settlements: settlementIds.size };
}

/**
 * Moves a guest member's ledger over to the real member. Used when the person behind an
 * invited email finally joins. Cross-module writes are deliberate and limited to this
 * reassignment: the guest row disappears, the history must not.
 */
export async function moveMemberHistory(fromMemberId: string, toMemberId: string): Promise<void> {
  if (fromMemberId === toMemberId) return;
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.update(expensePayers).set({ memberId: toMemberId }).where(eq(expensePayers.memberId, fromMemberId));
    await tx.update(expenseShares).set({ memberId: toMemberId }).where(eq(expenseShares.memberId, fromMemberId));
    await tx.update(expenseItemShares).set({ memberId: toMemberId }).where(eq(expenseItemShares.memberId, fromMemberId));
    // A guest who settled with themselves leaves a self-payment behind; it means nothing.
    await tx
      .delete(settlements)
      .where(and(eq(settlements.fromMemberId, fromMemberId), eq(settlements.toMemberId, fromMemberId)));
    await tx.update(settlements).set({ fromMemberId: toMemberId }).where(eq(settlements.fromMemberId, fromMemberId));
    await tx.update(settlements).set({ toMemberId: toMemberId }).where(eq(settlements.toMemberId, fromMemberId));
  });
}

export interface CreateGroupRowInput {
  name: string;
  emoji: string;
  coverColor: string;
  type: "trip" | "house" | "couple" | "other";
  currency: string;
  simplifyDebts: boolean;
  defaultSplitMethod: "equal" | "shares" | "percent" | "exact" | "adjustment" | "itemized";
  createdBy: string;
}

export async function createGroupWithOwner(input: CreateGroupRowInput): Promise<{ group: Group; ownerMember: GroupMember }> {
  const db = getDb();
  return db.transaction(async (tx) => {
    const [group] = await tx.insert(groups).values(input).returning();
    if (!group) throw new Error("failed to create group");
    const [ownerMember] = await tx
      .insert(groupMembers)
      .values({ groupId: group.id, userId: input.createdBy, role: "owner" })
      .returning();
    if (!ownerMember) throw new Error("failed to create owner membership");
    return { group, ownerMember };
  });
}

export async function updateGroupRow(groupId: string, patch: Partial<Group>): Promise<Group> {
  const db = getDb();
  const [row] = await db
    .update(groups)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(groups.id, groupId))
    .returning();
  if (!row) throw new Error("group not found");
  return row;
}

/* ------------------------------------------------------------------- invites */

export async function insertGroupInvite(input: {
  groupId: string;
  email: string | null;
  invitedBy: string | null;
  tokenHash: string;
  role: MemberRole;
  expiresAt: Date;
}): Promise<void> {
  const db = getDb();
  await db.insert(groupInvites).values(input);
}

export async function findGroupInviteByHash(tokenHash: string): Promise<GroupInvite | null> {
  const db = getDb();
  const [row] = await db.select().from(groupInvites).where(eq(groupInvites.tokenHash, tokenHash)).limit(1);
  return row ?? null;
}

export async function markGroupInviteAccepted(inviteId: string, at: Date = new Date()): Promise<void> {
  const db = getDb();
  await db.update(groupInvites).set({ acceptedAt: at }).where(eq(groupInvites.id, inviteId));
}

export async function findGroupByInviteToken(token: string): Promise<Group | null> {
  const db = getDb();
  const [row] = await db.select().from(groups).where(eq(groups.inviteToken, token)).limit(1);
  return row ?? null;
}

export async function removeGroupInviteRow(inviteId: string): Promise<void> {
  const db = getDb();
  await db.delete(groupInvites).where(eq(groupInvites.id, inviteId));
}

/* -------------------------------------------------------------------- ledger */

const NO_ROWS: GroupLedgerRows = { expenses: [], payers: [], shares: [], settlements: [] };

export async function groupLedgerRows(groupIds: readonly string[]): Promise<GroupLedgerRows> {
  if (groupIds.length === 0) return NO_ROWS;
  const ids = [...groupIds];
  const db = getDb();
  const [expenseRows, payerRows, shareRows, settlementRows] = await Promise.all([
    db
      .select({
        id: expenses.id,
        groupId: expenses.groupId,
        amountMinor: expenses.amountMinor,
        baseAmountMinor: expenses.baseAmountMinor,
        currency: expenses.currency,
        spentAt: expenses.spentAt,
      })
      .from(expenses)
      .where(and(inArray(expenses.groupId, ids), isNull(expenses.deletedAt)))
      .orderBy(asc(expenses.spentAt)),
    db
      .select({
        expenseId: expensePayers.expenseId,
        groupId: expenses.groupId,
        memberId: expensePayers.memberId,
        amountMinor: expensePayers.amountMinor,
      })
      .from(expensePayers)
      .innerJoin(expenses, eq(expenses.id, expensePayers.expenseId))
      .where(and(inArray(expenses.groupId, ids), isNull(expenses.deletedAt))),
    db
      .select({
        expenseId: expenseShares.expenseId,
        groupId: expenses.groupId,
        memberId: expenseShares.memberId,
        amountMinor: expenseShares.amountMinor,
      })
      .from(expenseShares)
      .innerJoin(expenses, eq(expenses.id, expenseShares.expenseId))
      .where(and(inArray(expenses.groupId, ids), isNull(expenses.deletedAt))),
    db
      .select({
        id: settlements.id,
        groupId: settlements.groupId,
        fromMemberId: settlements.fromMemberId,
        toMemberId: settlements.toMemberId,
        amountMinor: settlements.amountMinor,
        baseAmountMinor: settlements.baseAmountMinor,
      })
      .from(settlements)
      .where(and(inArray(settlements.groupId, ids), isNull(settlements.deletedAt))),
  ]);
  return {
    expenses: expenseRows as ExpenseInfoRow[],
    payers: payerRows as PayerRow[],
    shares: shareRows as ShareRow[],
    settlements: settlementRows as SettlementLedgerRow[],
  };
}

/** Latest thing that happened in each group: activity row, expense, or the group itself. */
export async function lastActivityByGroup(groupIds: readonly string[]): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (groupIds.length === 0) return out;
  const ids = [...groupIds];
  const db = getDb();
  const [activityRows, expenseRows] = await Promise.all([
    db
      .select({ groupId: activityEvents.groupId, at: sql<string | Date | null>`max(${activityEvents.createdAt})` })
      .from(activityEvents)
      .where(inArray(activityEvents.groupId, ids))
      .groupBy(activityEvents.groupId),
    db
      .select({ groupId: expenses.groupId, at: sql<string | Date | null>`max(${expenses.createdAt})` })
      .from(expenses)
      .where(and(inArray(expenses.groupId, ids), isNull(expenses.deletedAt)))
      .groupBy(expenses.groupId),
  ]);
  for (const row of [...activityRows, ...expenseRows]) {
    if (!row.groupId || !row.at) continue;
    const at = row.at instanceof Date ? row.at : new Date(row.at);
    if (Number.isNaN(at.getTime())) continue;
    const current = out.get(row.groupId);
    if (!current || at > current) out.set(row.groupId, at);
  }
  return out;
}

export interface SharedGroup {
  groupId: string;
  currency: string;
  myMemberId: string;
  theirMemberId: string;
}

/** Groups where both users are active members, with each side's member id. */
export async function sharedGroupsBetween(userId: string, otherUserId: string): Promise<SharedGroup[]> {
  const db = getDb();
  const rows = await db
    .select({
      groupId: groupMembers.groupId,
      userId: groupMembers.userId,
      memberId: groupMembers.id,
      currency: groups.currency,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(
      and(
        inArray(groupMembers.userId, [userId, otherUserId]),
        isNull(groupMembers.leftAt),
      ),
    );

  const byGroup = new Map<string, { currency: string; mine: string | null; theirs: string | null }>();
  for (const row of rows) {
    const entry = byGroup.get(row.groupId) ?? { currency: row.currency, mine: null, theirs: null };
    if (row.userId === userId) entry.mine = row.memberId;
    if (row.userId === otherUserId) entry.theirs = row.memberId;
    byGroup.set(row.groupId, entry);
  }

  const out: SharedGroup[] = [];
  for (const [groupId, entry] of byGroup) {
    if (entry.mine && entry.theirs) {
      out.push({ groupId, currency: entry.currency, myMemberId: entry.mine, theirMemberId: entry.theirs });
    }
  }
  return out;
}

/** Shared groups for many friends at once: Map<otherUserId, SharedGroup[]>. */
export async function sharedGroupsWithUsers(
  userId: string,
  otherUserIds: readonly string[],
): Promise<Map<string, SharedGroup[]>> {
  const out = new Map<string, SharedGroup[]>();
  const others = [...new Set(otherUserIds)].filter((id) => id !== userId);
  if (others.length === 0) return out;
  const db = getDb();
  const rows = await db
    .select({
      groupId: groupMembers.groupId,
      userId: groupMembers.userId,
      memberId: groupMembers.id,
      currency: groups.currency,
    })
    .from(groupMembers)
    .innerJoin(groups, eq(groups.id, groupMembers.groupId))
    .where(and(inArray(groupMembers.userId, [userId, ...others]), isNull(groupMembers.leftAt)));

  const myMemberships = new Map<string, string>();
  const byGroup = new Map<string, { currency: string; others: { userId: string; memberId: string }[] }>();
  for (const row of rows) {
    if (row.userId === userId) {
      myMemberships.set(row.groupId, row.memberId);
      continue;
    }
    if (!row.userId) continue;
    const entry = byGroup.get(row.groupId) ?? { currency: row.currency, others: [] };
    entry.others.push({ userId: row.userId, memberId: row.memberId });
    byGroup.set(row.groupId, entry);
  }

  for (const [groupId, entry] of byGroup) {
    const myMemberId = myMemberships.get(groupId);
    if (!myMemberId) continue;
    for (const other of entry.others) {
      const list = out.get(other.userId) ?? [];
      list.push({ groupId, currency: entry.currency, myMemberId, theirMemberId: other.memberId });
      out.set(other.userId, list);
    }
  }
  return out;
}
