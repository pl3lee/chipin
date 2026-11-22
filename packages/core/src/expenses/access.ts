import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { MemberRef } from "@chipin/contracts";
import { groupMembers, groups, users, type Database, type Group, type GroupMember } from "@chipin/db";
import { getDb } from "../db";
import { forbidden, notFound, validationError } from "../errors";
import { q, type Executor } from "./shared";

/**
 * Group membership is owned by the identity module, but the ledger has to enforce it on every
 * group-scoped read and write. These helpers read groups/group_members directly and never write
 * to them.
 */

export interface MemberRecord {
  memberId: string;
  groupId: string;
  userId: string | null;
  role: "owner" | "admin" | "member";
  displayName: string | null;
  guestName: string | null;
  invitedEmail: string | null;
  userName: string | null;
  userEmail: string | null;
  avatarColor: string | null;
  avatarUrl: string | null;
  leftAt: Date | null;
}

export const GUEST_AVATAR_COLOR = "#94a3b8";

export function memberName(member: MemberRecord): string {
  return (
    member.displayName?.trim() ||
    member.userName?.trim() ||
    member.guestName?.trim() ||
    member.invitedEmail?.trim() ||
    "Guest"
  );
}

export function toMemberRef(member: MemberRecord): MemberRef {
  return {
    memberId: member.memberId,
    userId: member.userId,
    name: memberName(member),
    avatarColor: member.avatarColor ?? GUEST_AVATAR_COLOR,
    avatarUrl: member.avatarUrl ?? null,
    isGhost: member.userId === null,
  };
}

const MEMBER_SELECT = {
  memberId: groupMembers.id,
  groupId: groupMembers.groupId,
  userId: groupMembers.userId,
  role: groupMembers.role,
  displayName: groupMembers.displayName,
  guestName: groupMembers.guestName,
  invitedEmail: groupMembers.invitedEmail,
  userName: users.name,
  userEmail: users.email,
  avatarColor: users.avatarColor,
  avatarUrl: users.avatarUrl,
  leftAt: groupMembers.leftAt,
};

function toMemberRecord(row: {
  memberId: string;
  groupId: string;
  userId: string | null;
  role: "owner" | "admin" | "member";
  displayName: string | null;
  guestName: string | null;
  invitedEmail: string | null;
  userName: string | null;
  userEmail: string | null;
  avatarColor: string | null;
  avatarUrl: string | null;
  leftAt: Date | null;
}): MemberRecord {
  return { ...row };
}

export async function loadGroup(executor: Executor, groupId: string): Promise<Group> {
  const [row] = await q(executor).select().from(groups).where(eq(groups.id, groupId)).limit(1);
  if (!row) throw notFound("Group");
  return row;
}

/** Active membership row for a user in a group, or null. */
export async function findMembership(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<GroupMember | null> {
  const [row] = await q(executor)
    .select()
    .from(groupMembers)
    .where(
      and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)),
    )
    .limit(1);
  return row ?? null;
}

/** Membership or 404 — callers must not learn about groups the actor cannot see. */
export async function requireMembership(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<GroupMember> {
  const membership = await findMembership(executor, groupId, userId);
  if (!membership) throw notFound("Group");
  return membership;
}

export async function requireGroupAdmin(
  executor: Executor,
  groupId: string,
  userId: string,
): Promise<GroupMember> {
  const membership = await requireMembership(executor, groupId, userId);
  if (membership.role !== "owner" && membership.role !== "admin") {
    throw forbidden("Only the group owner or an admin can do that");
  }
  return membership;
}

export function isGroupAdmin(membership: Pick<GroupMember, "role"> | null): boolean {
  return membership?.role === "owner" || membership?.role === "admin";
}

/** Every active membership of a user — the scope for global lists, balances and insights. */
export async function groupIdsForUser(executor: Executor, userId: string): Promise<string[]> {
  const rows = await q(executor)
    .select({ groupId: groupMembers.groupId })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)));
  return Array.from(new Set(rows.map((row) => row.groupId)));
}

/** Load members (active or not) by id, with their user for name/avatar. */
export async function loadMembers(
  executor: Executor,
  memberIds: readonly string[],
): Promise<Map<string, MemberRecord>> {
  const ids = Array.from(new Set(memberIds)).filter(Boolean);
  const out = new Map<string, MemberRecord>();
  if (ids.length === 0) return out;
  const rows = await q(executor)
    .select(MEMBER_SELECT)
    .from(groupMembers)
    .leftJoin(users, eq(users.id, groupMembers.userId))
    .where(inArray(groupMembers.id, ids));
  for (const row of rows) out.set(row.memberId, toMemberRecord(row));
  return out;
}

/** Every active member of a group, ordered owner → admin → member, then by join date. */
export async function loadGroupMembers(executor: Executor, groupId: string): Promise<MemberRecord[]> {
  const rows = await q(executor)
    .select(MEMBER_SELECT)
    .from(groupMembers)
    .leftJoin(users, eq(users.id, groupMembers.userId))
    .where(and(eq(groupMembers.groupId, groupId), isNull(groupMembers.leftAt)))
    .orderBy(sql`case ${groupMembers.role} when 'owner' then 0 when 'admin' then 1 else 2 end`, groupMembers.joinedAt);
  return rows.map(toMemberRecord);
}

/**
 * Validate that every member id belongs to the given group and has not left.
 * Returns the loaded records so callers never re-query.
 */
export async function requireMembersInGroup(
  executor: Executor,
  groupId: string,
  memberIds: readonly string[],
): Promise<Map<string, MemberRecord>> {
  const ids = Array.from(new Set(memberIds)).filter(Boolean);
  const members = await loadMembers(executor, ids);
  const missing: string[] = [];
  for (const id of ids) {
    const member = members.get(id);
    if (!member || member.groupId !== groupId || member.leftAt !== null) missing.push(id);
  }
  if (missing.length > 0) {
    throw validationError("Every payer and participant must be an active member of this group", {
      memberIds: missing.join(", "),
    });
  }
  return members;
}

/** Active member count per group — used to classify one-on-one "friend" groups. */
export async function activeMemberCounts(
  executor: Executor,
  groupIds: readonly string[],
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (groupIds.length === 0) return out;
  const rows = await q(executor)
    .select({ groupId: groupMembers.groupId, count: sql<number>`count(*)::int` })
    .from(groupMembers)
    .where(and(inArray(groupMembers.groupId, groupIds), isNull(groupMembers.leftAt)))
    .groupBy(groupMembers.groupId);
  for (const row of rows) out.set(row.groupId, row.count);
  return out;
}

/** The actor's member ids across all their groups, for "my share" lookups. */
export async function memberIdsForUser(executor: Executor, userId: string): Promise<string[]> {
  const rows = await q(executor)
    .select({ id: groupMembers.id })
    .from(groupMembers)
    .where(and(eq(groupMembers.userId, userId), isNull(groupMembers.leftAt)));
  return rows.map((row) => row.id);
}
