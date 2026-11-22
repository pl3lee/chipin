import { eq, inArray, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expensePayers, expenseShares, expenses, groupInvites, groupMembers, groups, notifications, activityEvents, users } from "@chipin/db";
import { getDb } from "../src/db";
import { sha256 } from "../src/crypto";
import { createUser } from "../src/identity/repo";
import * as groupsRepo from "../src/groups/repo";
import {
  addMember,
  createGroup,
  createInviteLink,
  getGroup,
  joinGroupWithToken,
  listGroups,
  removeMember,
} from "../src/groups";
import { acceptFriendRequest, listFriends, sendFriendRequest } from "../src/friends";
import type { User } from "@chipin/db";

/**
 * Real-Postgres integration test for the group detail SQL and guest reconciliation.
 * Skipped automatically when DATABASE_URL is not set (CI without a database).
 */

const enabled = Boolean(process.env.DATABASE_URL);
const suffix = Math.random().toString(36).slice(2, 10);
const email = (label: string) => `it-${label}-${suffix}@chipin.test`;

describe.skipIf(!enabled)("groups + friends against postgres", () => {
  let owner: User;
  let friend: User;
  let outsider: User;
  let groupId = "";
  let ownerMemberId = "";
  let friendMemberId = "";
  let guestEmail = "";
  let friendEmail = "";

  beforeAll(async () => {
    owner = await createUser({ name: "Owner Ola", email: email("owner"), passwordHash: "x" });
    friendEmail = email("friend");
    friend = await createUser({ name: "Friend Finn", email: friendEmail, passwordHash: "x" });
    outsider = await createUser({ name: "Outsider Sam", email: email("outsider"), passwordHash: "x" });
    guestEmail = email("guest");

    const detail = await createGroup(owner, {
      name: "Dolomites trip",
      emoji: "🏔️",
      type: "trip",
      currency: "USD",
      memberEmails: [friendEmail],
    });
    groupId = detail.id;
    ownerMemberId = detail.members.find((member) => member.userId === owner.id)?.memberId ?? "";
    friendMemberId = detail.members.find((member) => member.userId === friend.id)?.memberId ?? "";
    expect(ownerMemberId).toBeTruthy();
    expect(friendMemberId).toBeTruthy();
  });

  afterAll(async () => {
    const db = getDb();
    await db.delete(activityEvents).where(inArray(activityEvents.actorId, [owner.id, friend.id, outsider.id]));
    await db.delete(notifications).where(inArray(notifications.userId, [owner.id, friend.id, outsider.id]));
    if (groupId) await db.delete(groups).where(eq(groups.id, groupId));
    await db.delete(users).where(inArray(users.id, [owner.id, friend.id, outsider.id]));
    await getDb().$client.end({ timeout: 5 });
  });

  it("creates a group with the creator as owner and existing users added directly", async () => {
    const detail = await getGroup(owner.id, groupId);
    expect(detail.name).toBe("Dolomites trip");
    expect(detail.memberCount).toBe(2);
    expect(detail.members.map((member) => member.role).sort()).toEqual(["member", "owner"]);
    expect(detail.totals).toEqual({ totalMinor: 0, thisMonthMinor: 0, currency: "USD", expenseCount: 0 });
  });

  it("rejects non-members with not_found and blocks plain members from managing", async () => {
    await expect(getGroup(outsider.id, groupId)).rejects.toMatchObject({ code: "not_found", status: 404 });
    await expect(createInviteLink(friend, groupId)).rejects.toMatchObject({ code: "forbidden", status: 403 });
  });

  it("rolls up payers, shares and settlements into balances and suggestions", async () => {
    const db = getDb();
    const [expense] = await db
      .insert(expenses)
      .values({
        groupId,
        createdBy: owner.id,
        description: "Rifugio dinner",
        amountMinor: 10_000,
        currency: "USD",
        baseAmountMinor: 10_000,
        baseCurrency: "USD",
        splitMethod: "equal",
      })
      .returning();
    if (!expense) throw new Error("expense fixture failed");
    await db.insert(expensePayers).values({ expenseId: expense.id, memberId: ownerMemberId, amountMinor: 10_000 });
    await db.insert(expenseShares).values([
      { expenseId: expense.id, memberId: ownerMemberId, amountMinor: 5_000 },
      { expenseId: expense.id, memberId: friendMemberId, amountMinor: 5_000 },
    ]);

    const detail = await getGroup(owner.id, groupId);
    const balances = new Map(detail.balances.map((balance) => [balance.memberId, balance.amountMinor]));
    expect(balances.get(ownerMemberId)).toBe(5_000);
    expect(balances.get(friendMemberId)).toBe(-5_000);
    expect(detail.myBalanceMinor).toBe(5_000);
    expect(detail.totals.totalMinor).toBe(10_000);
    expect(detail.totals.expenseCount).toBe(1);
    expect(detail.suggestedSettlements).toEqual([
      { fromMemberId: friendMemberId, toMemberId: ownerMemberId, amountMinor: 5_000, currency: "USD" },
    ]);

    const listed = await listGroups(owner);
    expect(listed.find((group) => group.id === groupId)?.myBalanceMinor).toBe(5_000);
    expect(listed.find((group) => group.id === groupId)?.lastActivityAt).toBeTruthy();
  });

  it("adds an unknown email as a guest and moves its history when the person joins", async () => {
    const db = getDb();
    const afterInvite = await addMember(owner, groupId, { email: guestEmail });
    const guest = afterInvite.members.find((member) => member.isGhost && member.name === guestEmail);
    expect(guest).toBeTruthy();
    expect(guest?.userId).toBeNull();
    expect(afterInvite.memberCount).toBe(3);

    // The guest already has history (that is the whole point of guest members).
    const [guestExpense] = await db
      .insert(expenses)
      .values({
        groupId,
        createdBy: owner.id,
        description: "Cable car",
        amountMinor: 6_000,
        currency: "USD",
        baseAmountMinor: 6_000,
        baseCurrency: "USD",
        splitMethod: "equal",
      })
      .returning();
    if (!guestExpense || !guest) throw new Error("guest fixture failed");
    await db.insert(expensePayers).values({ expenseId: guestExpense.id, memberId: guest.memberId, amountMinor: 6_000 });
    await db.insert(expenseShares).values([
      { expenseId: guestExpense.id, memberId: ownerMemberId, amountMinor: 3_000 },
      { expenseId: guestExpense.id, memberId: guest.memberId, amountMinor: 3_000 },
    ]);

    // The joining user presents a per-email invite token.
    const token = "test-invite-" + Math.random().toString(36).slice(2);
    await db.insert(groupInvites).values({
      groupId,
      email: guestEmail,
      invitedBy: owner.id,
      tokenHash: sha256(token),
      role: "member",
      expiresAt: new Date(Date.now() + 86_400_000),
    });
    const guestUser = await createUser({ name: "Guest Gia", email: guestEmail, passwordHash: "x" });

    const joined = await joinGroupWithToken({ user: guestUser, token });
    expect(joined.joined).toBe(true);
    expect(joined.group.memberCount).toBe(3);

    const memberRow = (await groupsRepo.listMembers(groupId, { includeLeft: true })).find(
      (row) => row.member.userId === guestUser.id,
    );
    expect(memberRow).toBeTruthy();
    expect(memberRow?.member.id).not.toBe(guest?.memberId);

    // History moved: both expense rows now point at the real member, guest row is gone.
    const payerRows = await db.select().from(expensePayers).where(eq(expensePayers.memberId, memberRow!.member.id));
    expect(payerRows.length).toBe(1);
    const shareCount = await db.select().from(expenseShares).where(eq(expenseShares.memberId, memberRow!.member.id));
    expect(shareCount.length).toBe(1);
    const guestRows = await db.select().from(groupMembers).where(eq(groupMembers.id, guest!.memberId));
    expect(guestRows.length).toBe(0);

    const detail = await getGroup(guestUser.id, groupId);
    expect(detail.members.find((member) => member.userId === guestUser.id)?.balanceMinor).toBe(3_000);
    await db.delete(users).where(eq(users.id, guestUser.id));
  });

  it("refuses to remove the owner or a member with history, and explains why", async () => {
    await expect(
      removeMember({ actor: owner, groupId, memberId: ownerMemberId }),
    ).rejects.toMatchObject({ code: "conflict" });
    await expect(
      removeMember({ actor: owner, groupId, memberId: friendMemberId }),
    ).rejects.toThrowError(/still on .*expense/);
  });

  it("removes a member with no history", async () => {
    const withGuest = await addMember(owner, groupId, { guestName: "Temporary Tina" });
    const guest = withGuest.members.find((member) => member.name === "Temporary Tina");
    expect(guest).toBeTruthy();
    const after = await removeMember({ actor: owner, groupId, memberId: guest!.memberId });
    expect(after.members.find((member) => member.memberId === guest!.memberId)).toBeUndefined();
  });

  it("computes the per-friend balance from shared-group expenses", async () => {
    const requested = await sendFriendRequest(owner, { email: friendEmail });
    expect(requested.outgoing).toHaveLength(1);

    const incoming = await listFriends(friend);
    expect(incoming.incoming).toHaveLength(1);
    const accepted = await acceptFriendRequest(friend, incoming.incoming[0]!.id);
    // Persisted from the friend's point of view: the friend is owed 5000 by the owner, so −5000.
    const friendView = accepted.friends.find((row) => row.user.id === owner.id);
    expect(friendView).toBeTruthy();
    expect(friendView?.balanceMinor).toBe(-5_000);
    expect(friendView?.currency).toBe("USD");

    const ownerView = (await listFriends(owner)).friends.find((row) => row.user.id === friend.id);
    expect(ownerView?.balanceMinor).toBe(5_000);
  });

  it("returns invite-link urls with a 14 day expiry", async () => {
    const link = await createInviteLink(owner, groupId);
    expect(link.url).toContain("/signup?invite=");
    const days = (new Date(link.expiresAt).getTime() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(13.9);
    expect(days).toBeLessThan(14.1);
    const row = await getDb().select().from(groups).where(eq(groups.id, groupId));
    expect(row[0]?.inviteToken).toBeTruthy();
  });
});
