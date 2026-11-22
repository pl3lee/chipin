import type {
  AddMemberInput,
  CreateGroupInput,
  GroupDetailDTO,
  GroupInviteDTO,
  GroupMemberDTO,
  GroupSummaryDTO,
  JoinGroupResponse,
  MemberRef,
  UpdateGroupInput,
} from "@chipin/contracts";
import type { Group, GroupMember, User } from "@chipin/db";
import { publicBaseUrl } from "../db";
import { randomToken, sha256 } from "../crypto";
import { sendMail } from "../email/index";
import { groupInviteTemplate } from "../email/templates";
import { AppError, badRequest, conflict, forbidden, notFound } from "../errors";
import { limitsFor } from "../entitlements";
import { findUserByEmail, findUserById, normalizeEmail } from "../identity/repo";
import { countActiveGroups } from "../identity/usage";
import { buildGroupBalances, rowsForGroup } from "./balances";
import { displayNameFor, planMembershipReconciliation } from "./guest";
import { notifyUser, recordActivity } from "./events";
import * as repo from "./repo";

/**
 * Groups: the shared ledger's social shell. Membership is the authorization boundary for
 * everything group-scoped; balances are computed from ledger rows (never stored).
 */

export const GROUP_INVITE_TTL_MS = 14 * 24 * 60 * 60 * 1000;

function proLimit(message: string, feature: string): AppError {
  return new AppError("pro_required", message, 402, { feature });
}

function memberRef(member: GroupMember, user: User | null): MemberRef {
  return {
    memberId: member.id,
    userId: member.userId,
    name: displayNameFor({
      displayName: member.displayName,
      guestName: member.guestName,
      invitedEmail: member.invitedEmail,
      user,
    }),
    avatarColor: user?.avatarColor ?? "#8b8577",
    avatarUrl: user?.avatarUrl ?? null,
    isGhost: member.userId === null,
  };
}

function summaryFrom(
  group: Group,
  memberCount: number,
  myBalanceMinor: number,
  lastActivityAt: Date | null,
): GroupSummaryDTO {
  return {
    id: group.id,
    name: group.name,
    emoji: group.emoji,
    coverColor: group.coverColor,
    type: group.type,
    currency: group.currency,
    simplifyDebts: group.simplifyDebts,
    defaultSplitMethod: group.defaultSplitMethod,
    memberCount,
    myBalanceMinor,
    lastActivityAt: lastActivityAt?.toISOString() ?? null,
    archivedAt: group.archivedAt?.toISOString() ?? null,
    createdAt: group.createdAt.toISOString(),
  };
}

async function requireMembership(
  groupId: string,
  userId: string,
  options: { manage?: boolean } = {},
): Promise<{ group: Group; member: GroupMember }> {
  const row = await repo.findGroupForMember(groupId, userId);
  if (!row) throw notFound("Group");
  if (options.manage && row.member.role === "member") {
    throw forbidden("Only the group owner or an admin can do that.");
  }
  return row;
}

async function assertMemberRoom(groupId: string, plan: User["plan"]): Promise<void> {
  const limit = limitsFor(plan).maxMembersPerGroup;
  const counts = await repo.activeMemberCounts([groupId]);
  if ((counts.get(groupId) ?? 0) >= limit) {
    throw proLimit(`The free plan allows ${limit} members per group. Upgrade to Pro for bigger groups.`, "maxMembersPerGroup");
  }
}

export async function groupSummaryFor(userId: string, groupId: string): Promise<GroupSummaryDTO> {
  const row = await repo.findGroupForMember(groupId, userId);
  if (!row) throw notFound("Group");
  const [counts, ledger, lastActivity] = await Promise.all([
    repo.activeMemberCounts([groupId]),
    repo.groupLedgerRows([groupId]),
    repo.lastActivityByGroup([groupId]),
  ]);
  const computed = buildGroupBalances({
    ...rowsForGroup(ledger, groupId),
    currency: row.group.currency,
    myMemberId: row.member.id,
    simplifyDebts: row.group.simplifyDebts,
  });
  return summaryFrom(row.group, counts.get(groupId) ?? 1, computed.myBalanceMinor, lastActivity.get(groupId) ?? null);
}

export async function listGroups(user: User): Promise<GroupSummaryDTO[]> {
  const memberships = await repo.listGroupsForUser(user.id);
  if (memberships.length === 0) return [];
  const groupIds = memberships.map((row) => row.group.id);
  const [counts, ledger, lastActivity] = await Promise.all([
    repo.activeMemberCounts(groupIds),
    repo.groupLedgerRows(groupIds),
    repo.lastActivityByGroup(groupIds),
  ]);
  return memberships.map(({ group, member }) => {
    const computed = buildGroupBalances({
      ...rowsForGroup(ledger, group.id),
      currency: group.currency,
      myMemberId: member.id,
      simplifyDebts: group.simplifyDebts,
    });
    return summaryFrom(group, counts.get(group.id) ?? 1, computed.myBalanceMinor, lastActivity.get(group.id) ?? null);
  });
}

export async function getGroup(userId: string, groupId: string): Promise<GroupDetailDTO> {
  const row = await requireMembership(groupId, userId);
  const [members, ledger, lastActivity] = await Promise.all([
    repo.listMembers(groupId),
    repo.groupLedgerRows([groupId]),
    repo.lastActivityByGroup([groupId]),
  ]);
  const computed = buildGroupBalances({
    ...rowsForGroup(ledger, groupId),
    currency: row.group.currency,
    myMemberId: row.member.id,
    simplifyDebts: row.group.simplifyDebts,
  });
  const balanceByMember = new Map(computed.balances.map((balance) => [balance.memberId, balance.amountMinor]));
  const memberDTOs: GroupMemberDTO[] = members.map(({ member, user }) => ({
    ...memberRef(member, user),
    role: member.role,
    joinedAt: member.joinedAt.toISOString(),
    isActive: member.leftAt === null,
    balanceMinor: balanceByMember.get(member.id) ?? 0,
  }));
  const summary = summaryFrom(row.group, memberDTOs.length, computed.myBalanceMinor, lastActivity.get(groupId) ?? null);
  return {
    ...summary,
    members: memberDTOs,
    membersPreview: memberDTOs.slice(0, 4).map((member) => ({
      memberId: member.memberId,
      userId: member.userId,
      name: member.name,
      avatarColor: member.avatarColor,
      avatarUrl: member.avatarUrl,
      isGhost: member.isGhost,
    })),
    balances: computed.balances,
    suggestedSettlements: computed.suggestedSettlements,
    totals: computed.totals,
  };
}

/* -------------------------------------------------------------------- create */

export async function createGroup(user: User, input: CreateGroupInput): Promise<GroupDetailDTO> {
  const limits = limitsFor(user.plan);
  const used = await countActiveGroups(user.id);
  if (used >= limits.maxGroups) {
    throw proLimit(
      `The free plan allows ${limits.maxGroups} groups. Upgrade to Pro for unlimited groups.`,
      "maxGroups",
    );
  }
  // Accounts created in simple auth mode have no email, so they simply never match here.
  const myEmail = user.email ? normalizeEmail(user.email) : null;
  const emails = [
    ...new Set(
      (input.memberEmails ?? [])
        .map((email) => normalizeEmail(email))
        .filter((email) => email.length > 0 && email !== myEmail),
    ),
  ];
  if (1 + emails.length > limits.maxMembersPerGroup) {
    throw proLimit(
      `The free plan allows ${limits.maxMembersPerGroup} members per group. Upgrade to Pro for bigger groups.`,
      "maxMembersPerGroup",
    );
  }

  const { group } = await repo.createGroupWithOwner({
    name: input.name.trim(),
    emoji: input.emoji?.trim() || "🧾",
    coverColor: input.coverColor ?? "#1f7a5a",
    type: input.type ?? "other",
    currency: (input.currency ?? user.defaultCurrency).toUpperCase(),
    simplifyDebts: input.simplifyDebts ?? user.simplifyDebts,
    defaultSplitMethod: input.defaultSplitMethod ?? user.defaultSplitMethod,
    createdBy: user.id,
  });

  await recordActivity({
    groupId: group.id,
    actorId: user.id,
    type: "group.created",
    summary: `${user.name} created ${group.name}`,
    data: { groupId: group.id, groupName: group.name },
  });

  for (const email of emails) {
    await addMemberRecord({ group, actor: user, email, silentDuplicates: true });
  }

  return getGroup(user.id, group.id);
}

/* -------------------------------------------------------------------- update */

export async function updateGroup(user: User, groupId: string, input: UpdateGroupInput): Promise<GroupDetailDTO> {
  const membership = await requireMembership(groupId, user.id, { manage: true });
  const patch: Partial<Group> = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.emoji !== undefined) patch.emoji = input.emoji.trim() || "🧾";
  if (input.coverColor !== undefined) patch.coverColor = input.coverColor;
  if (input.type !== undefined) patch.type = input.type;
  if (input.currency !== undefined) patch.currency = input.currency.toUpperCase();
  if (input.simplifyDebts !== undefined) patch.simplifyDebts = input.simplifyDebts;
  if (input.defaultSplitMethod !== undefined) patch.defaultSplitMethod = input.defaultSplitMethod;
  if (input.archived !== undefined) patch.archivedAt = input.archived ? new Date() : null;

  const changed = Object.keys(patch).length > 0;
  const group = changed ? await repo.updateGroupRow(groupId, patch) : membership.group;

  if (changed) {
    await recordActivity({
      groupId,
      actorId: user.id,
      type: "group.updated",
      summary: `${user.name} updated ${group.name}`,
      data: { groupId, fields: Object.keys(patch) },
    });
  }

  for (const email of input.memberEmails ?? []) {
    await addMemberRecord({ group, actor: user, email, silentDuplicates: true });
  }

  return getGroup(user.id, groupId);
}

export async function archiveGroup(user: User, groupId: string): Promise<GroupDetailDTO> {
  const membership = await requireMembership(groupId, user.id, { manage: true });
  if (!membership.group.archivedAt) {
    await repo.updateGroupRow(groupId, { archivedAt: new Date() });
    await recordActivity({
      groupId,
      actorId: user.id,
      type: "group.archived",
      summary: `${user.name} archived ${membership.group.name}`,
      data: { groupId },
    });
  }
  return getGroup(user.id, groupId);
}

export async function restoreGroup(user: User, groupId: string): Promise<GroupDetailDTO> {
  const membership = await requireMembership(groupId, user.id, { manage: true });
  if (membership.group.archivedAt) {
    await repo.updateGroupRow(groupId, { archivedAt: null });
    await recordActivity({
      groupId,
      actorId: user.id,
      type: "group.restored",
      summary: `${user.name} restored ${membership.group.name}`,
      data: { groupId },
    });
  }
  return getGroup(user.id, groupId);
}

/* ------------------------------------------------------------------- members */

export interface AddMemberResult {
  member: GroupMember;
  kind: "user" | "invited-guest" | "guest";
}

async function transferGuestHistory(guestMemberIds: readonly string[], targetMemberId: string): Promise<void> {
  for (const guestId of guestMemberIds) {
    await repo.moveMemberHistory(guestId, targetMemberId);
    await repo.deleteMemberRow(guestId);
  }
}

/** Inserts, or brings back a member who had left, and folds in any matching guest history. */
async function upsertUserMember(input: {
  group: Group;
  user: User;
  role?: repo.MemberRole;
}): Promise<{ member: GroupMember; alreadyActive: boolean }> {
  const members = await repo.listMembers(input.group.id, { includeLeft: true });
  const plan = planMembershipReconciliation(
    members.map((row) => row.member),
    // Username-only accounts have no email, so they can only match by userId.
    { userId: input.user.id, email: input.user.email ?? "" },
  );

  if (plan.existingMemberId) {
    const existing = members.find((row) => row.member.id === plan.existingMemberId)?.member;
    if (existing) {
      if (!existing.leftAt) {
        await transferGuestHistory(plan.guestMemberIds, existing.id);
        return { member: existing, alreadyActive: true };
      }
      const member = await repo.updateMemberRow(existing.id, { leftAt: null });
      await transferGuestHistory(plan.guestMemberIds, member.id);
      return { member, alreadyActive: false };
    }
  }

  const member = await repo.insertMember({
    groupId: input.group.id,
    userId: input.user.id,
    // There is exactly one owner; ownership moves through updateMember instead.
    role: input.role === "owner" ? "member" : (input.role ?? "member"),
  });
  await transferGuestHistory(plan.guestMemberIds, member.id);
  return { member, alreadyActive: false };
}

async function issueGroupInviteEmail(input: {
  group: Group;
  actor: User;
  email: string;
  role?: repo.MemberRole;
}): Promise<GroupInviteDTO> {
  const token = randomToken(24);
  const expiresAt = new Date(Date.now() + GROUP_INVITE_TTL_MS);
  await repo.insertGroupInvite({
    groupId: input.group.id,
    email: normalizeEmail(input.email),
    invitedBy: input.actor.id,
    tokenHash: sha256(token),
    role: input.role === "owner" ? "member" : (input.role ?? "member"),
    expiresAt,
  });
  const url = `${publicBaseUrl()}/signup?invite=${encodeURIComponent(token)}`;
  const template = groupInviteTemplate({
    inviterName: input.actor.name,
    groupName: input.group.name,
    url,
  });
  await sendMail({ to: normalizeEmail(input.email), subject: template.subject, body: template.body, html: template.html });
  return { url, expiresAt: expiresAt.toISOString() };
}

export async function addMemberRecord(input: {
  group: Group;
  actor: User;
  email?: string;
  userId?: string;
  guestName?: string;
  role?: repo.MemberRole;
  silentDuplicates?: boolean;
}): Promise<AddMemberResult | null> {
  await assertMemberRoom(input.group.id, input.actor.plan);

  if (input.userId) {
    const target = await findUserById(input.userId);
    if (!target) throw notFound("User");
    const { member, alreadyActive } = await upsertUserMember({ group: input.group, user: target, role: input.role });
    if (alreadyActive) {
      if (input.silentDuplicates) return null;
      throw conflict(`${target.name} is already in ${input.group.name}.`);
    }
    await recordActivity({
      groupId: input.group.id,
      actorId: input.actor.id,
      type: "member.added",
      summary: `${input.actor.name} added ${target.name} to ${input.group.name}`,
      data: { groupId: input.group.id, memberId: member.id, userId: target.id },
    });
    await notifyUser({
      userId: target.id,
      type: "group.member_added",
      title: `You were added to ${input.group.name}`,
      body: `${input.actor.name} added you to ${input.group.name}.`,
      data: { groupId: input.group.id, summary: `${input.actor.name} added you to ${input.group.name}` },
    });
    return { member, kind: "user" };
  }

  if (input.email) {
    const email = normalizeEmail(input.email);
    const target = await findUserByEmail(email);
    if (target) {
      const { member, alreadyActive } = await upsertUserMember({ group: input.group, user: target, role: input.role });
      if (alreadyActive) {
        if (input.silentDuplicates) return null;
        throw conflict(`${target.name} is already in ${input.group.name}.`);
      }
      await recordActivity({
        groupId: input.group.id,
        actorId: input.actor.id,
        type: "member.added",
        summary: `${input.actor.name} added ${target.name} to ${input.group.name}`,
        data: { groupId: input.group.id, memberId: member.id, userId: target.id },
      });
      await notifyUser({
        userId: target.id,
        type: "group.member_added",
        title: `You were added to ${input.group.name}`,
        body: `${input.actor.name} added you to ${input.group.name}.`,
        data: { groupId: input.group.id, summary: `${input.actor.name} added you to ${input.group.name}` },
      });
      return { member, kind: "user" };
    }

    // No account yet: keep the person as a guest member so expenses still work, and email an invite.
    const existingGuest = await repo.findMemberByInvitedEmail(input.group.id, email);
    if (existingGuest && input.silentDuplicates) return null;
    const member =
      existingGuest ??
      (await repo.insertMember({
        groupId: input.group.id,
        invitedEmail: email,
        role: input.role === "owner" ? "member" : (input.role ?? "member"),
      }));
    await issueGroupInviteEmail({ group: input.group, actor: input.actor, email, role: input.role });
    await recordActivity({
      groupId: input.group.id,
      actorId: input.actor.id,
      type: "member.invited",
      summary: `${input.actor.name} invited ${email} to ${input.group.name}`,
      data: { groupId: input.group.id, memberId: member.id, email },
    });
    return { member, kind: "invited-guest" };
  }

  if (input.guestName) {
    const member = await repo.insertMember({
      groupId: input.group.id,
      guestName: input.guestName.trim(),
      role: input.role === "owner" ? "member" : (input.role ?? "member"),
    });
    await recordActivity({
      groupId: input.group.id,
      actorId: input.actor.id,
      type: "member.added",
      summary: `${input.actor.name} added ${input.guestName} as a guest in ${input.group.name}`,
      data: { groupId: input.group.id, memberId: member.id },
    });
    return { member, kind: "guest" };
  }

  throw badRequest("Provide an email, a userId or a guest name.");
}

export async function addMember(user: User, groupId: string, input: AddMemberInput): Promise<GroupDetailDTO> {
  const membership = await requireMembership(groupId, user.id, { manage: true });
  if (input.role === "owner") {
    throw badRequest("Ownership is transferred from the member list, not when adding someone.");
  }
  await addMemberRecord({
    group: membership.group,
    actor: user,
    email: input.email,
    userId: input.userId,
    guestName: input.guestName,
    role: input.role,
  });
  return getGroup(user.id, groupId);
}

export async function updateMember(input: {
  actor: User;
  groupId: string;
  memberId: string;
  displayName?: string;
  role?: repo.MemberRole;
}): Promise<GroupDetailDTO> {
  const membership = await requireMembership(input.groupId, input.actor.id);
  const target = await repo.findMember(input.groupId, input.memberId);
  if (!target) throw notFound("Member");
  const isSelf = target.member.userId === input.actor.id;
  if (!isSelf && membership.member.role === "member") {
    throw forbidden("Only the group owner or an admin can edit other members.");
  }
  const patch: { displayName?: string | null; role?: repo.MemberRole } = {};
  if (input.displayName !== undefined) patch.displayName = input.displayName.trim();

  if (input.role && input.role !== target.member.role) {
    if (membership.member.role !== "owner") {
      throw forbidden("Only the group owner can change roles.");
    }
    if (input.role === "owner") {
      await repo.updateMemberRow(membership.member.id, { role: "admin" });
      patch.role = "owner";
    } else {
      patch.role = input.role;
    }
  }

  const updated = Object.keys(patch).length > 0
    ? await repo.updateMemberRow(target.member.id, patch)
    : target.member;
  const name = memberRef(updated, target.user).name;
  await recordActivity({
    groupId: input.groupId,
    actorId: input.actor.id,
    type: "member.updated",
    summary: `${input.actor.name} updated ${name} in ${membership.group.name}`,
    data: { groupId: input.groupId, memberId: updated.id, role: updated.role },
  });
  return getGroup(input.actor.id, input.groupId);
}

export async function removeMember(input: {
  actor: User;
  groupId: string;
  memberId: string;
}): Promise<GroupDetailDTO> {
  const membership = await requireMembership(input.groupId, input.actor.id);
  const target = await repo.findMember(input.groupId, input.memberId);
  if (!target) throw notFound("Member");
  const isSelf = target.member.userId === input.actor.id;
  if (!isSelf && membership.member.role === "member") {
    throw forbidden("Only the group owner or an admin can remove members.");
  }
  if (target.member.role === "owner") {
    throw conflict("The group owner can't be removed. Hand over ownership first, or archive the group.");
  }
  const name = memberRef(target.member, target.user).name;
  if (!target.member.leftAt) {
    const usage = await repo.memberLedgerUsage(target.member.id);
    if (usage.expenses > 0 || usage.settlements > 0) {
      const parts: string[] = [];
      if (usage.expenses > 0) parts.push(`${usage.expenses} expense${usage.expenses === 1 ? "" : "s"}`);
      if (usage.settlements > 0) parts.push(`${usage.settlements} settlement${usage.settlements === 1 ? "" : "s"}`);
      throw conflict(
        `${name} is still on ${parts.join(" and ")}. Delete or reassign those first, then remove the member.`,
      );
    }
    await repo.updateMemberRow(target.member.id, { leftAt: new Date() });
    await recordActivity({
      groupId: input.groupId,
      actorId: input.actor.id,
      type: "member.left",
      summary: isSelf
        ? `${name} left ${membership.group.name}`
        : `${input.actor.name} removed ${name} from ${membership.group.name}`,
      data: { groupId: input.groupId, memberId: target.member.id },
    });
  }
  return getGroup(input.actor.id, input.groupId);
}

/* ------------------------------------------------------------------- invites */

export async function createInviteLink(user: User, groupId: string): Promise<GroupInviteDTO> {
  const membership = await requireMembership(groupId, user.id, { manage: true });
  const token = randomToken(24);
  const expiresAt = new Date(Date.now() + GROUP_INVITE_TTL_MS);
  await repo.updateGroupRow(groupId, { inviteToken: token, inviteTokenExpiresAt: expiresAt });
  await recordActivity({
    groupId,
    actorId: user.id,
    type: "group.invite_link",
    summary: `${user.name} created a join link for ${membership.group.name}`,
    data: { groupId, expiresAt: expiresAt.toISOString() },
  });
  return {
    url: `${publicBaseUrl()}/signup?invite=${encodeURIComponent(token)}`,
    expiresAt: expiresAt.toISOString(),
  };
}

export async function joinGroupWithToken(input: { user: User; token: string }): Promise<JoinGroupResponse & { joined: boolean }> {
  const token = input.token?.trim();
  if (!token) throw badRequest("This invite link is missing its token.");

  const invite = await repo.findGroupInviteByHash(sha256(token));
  let group: Group | null;
  let role: repo.MemberRole = "member";

  if (invite) {
    if (invite.acceptedAt) throw badRequest("This invite has already been used. Ask for a new one.");
    if (invite.expiresAt.getTime() <= Date.now()) throw badRequest("This invite has expired. Ask for a new one.");
    group = await repo.findGroup(invite.groupId);
    if (!group) throw notFound("Group");
    if (invite.email && normalizeEmail(invite.email) !== normalizeEmail(input.user.email ?? "")) {
      throw forbidden(`This invite was sent to ${invite.email}. Sign in to that account to accept it.`);
    }
    role = invite.role === "owner" ? "member" : invite.role;
  } else {
    group = await repo.findGroupByInviteToken(token);
    if (!group) throw badRequest("This invite link is invalid or has expired.");
    if (group.inviteTokenExpiresAt && group.inviteTokenExpiresAt.getTime() <= Date.now()) {
      throw badRequest("This invite link has expired. Ask for a new one.");
    }
  }

  const existing = await repo.findMembership({ groupId: group.id, userId: input.user.id });
  if (existing) {
    if (invite && !invite.acceptedAt) await repo.markGroupInviteAccepted(invite.id);
    return { group: await groupSummaryFor(input.user.id, group.id), joined: false };
  }

  const { member, alreadyActive } = await upsertUserMember({ group, user: input.user, role });
  if (!alreadyActive) {
    await recordActivity({
      groupId: group.id,
      actorId: input.user.id,
      type: "member.joined",
      summary: invite && invite.email
        ? `${input.user.name} joined ${group.name} with an invite`
        : `${input.user.name} joined ${group.name}`,
      data: { groupId: group.id, memberId: member.id },
    });
    const owner = await repo.findGroupOwner(group.id);
    if (owner?.user && owner.user.id !== input.user.id) {
      await notifyUser({
        userId: owner.user.id,
        type: "group.member_joined",
        title: `${input.user.name} joined ${group.name}`,
        body: `${input.user.name} is now in ${group.name}.`,
        data: { groupId: group.id, summary: `${input.user.name} joined ${group.name}` },
      });
    }
  }
  if (invite) await repo.markGroupInviteAccepted(invite.id);

  return { group: await groupSummaryFor(input.user.id, group.id), joined: !alreadyActive };
}
