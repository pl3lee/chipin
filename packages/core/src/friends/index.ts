import type { AddFriendInput, FriendDTO, FriendRequestDTO, FriendsResponse } from "@chipin/contracts";
import type { User } from "@chipin/db";
import { toUserSummary } from "../auth/index";
import { badRequest, conflict, forbidden, notFound } from "../errors";
import { findUserByEmail, findUserById, findUserByUsername, normalizeEmail } from "../identity/repo";
import { rowsForGroup } from "../groups/balances";
import { notifyUser, recordActivity } from "../groups/events";
import * as groupsRepo from "../groups/repo";
import { computeFriendBalance, type FriendPairLedger } from "./balances";
import * as repo from "./repo";
import type { Friendship } from "./repo";

/**
 * Friends: requests in both directions, and a per-person balance derived from the ledger
 * rows of every group the two people share.
 */

function otherSide(friendship: Friendship, userId: string): string {
  return friendship.requesterId === userId ? friendship.addresseeId : friendship.requesterId;
}

export async function listFriends(user: User): Promise<FriendsResponse> {
  const rows = await repo.listFriendshipsForUser(user.id);
  const accepted = rows.filter((row) => row.status === "accepted");
  const incoming = rows.filter((row) => row.status === "pending" && row.addresseeId === user.id);
  const outgoing = rows.filter((row) => row.status === "pending" && row.requesterId === user.id);

  const friendIds = accepted.map((row) => otherSide(row, user.id));
  const people = await repo.findUsersByIds([
    // The actor too: request DTOs carry both sides, including "me".
    user.id,
    ...friendIds,
    ...incoming.map((row) => row.requesterId),
    ...outgoing.map((row) => row.addresseeId),
  ]);

  const sharedByFriend = await groupsRepo.sharedGroupsWithUsers(user.id, friendIds);
  const sharedGroupIds = [...new Set([...sharedByFriend.values()].flat().map((pair) => pair.groupId))];
  const ledger = await groupsRepo.groupLedgerRows(sharedGroupIds);

  const friends: FriendDTO[] = [];
  for (const friendship of accepted) {
    const friendId = otherSide(friendship, user.id);
    const person = people.get(friendId);
    if (!person) continue;
    const pairs: FriendPairLedger[] = (sharedByFriend.get(friendId) ?? []).map((shared) => ({
      groupId: shared.groupId,
      currency: shared.currency,
      myMemberId: shared.myMemberId,
      theirMemberId: shared.theirMemberId,
      rows: rowsForGroup(ledger, shared.groupId),
    }));
    const balance = computeFriendBalance(pairs);
    friends.push({
      user: toUserSummary(person),
      balanceMinor: balance.balanceMinor,
      currency: balance.currency,
      since: (friendship.respondedAt ?? friendship.createdAt).toISOString(),
    });
  }
  friends.sort((a, b) => Math.abs(b.balanceMinor) - Math.abs(a.balanceMinor) || a.user.name.localeCompare(b.user.name));

  const toRequest = (friendship: Friendship): FriendRequestDTO | null => {
    const from = people.get(friendship.requesterId);
    const to = people.get(friendship.addresseeId);
    if (!from || !to) return null;
    return {
      id: friendship.id,
      from: toUserSummary(from),
      to: toUserSummary(to),
      status: friendship.status,
      createdAt: friendship.createdAt.toISOString(),
    };
  };

  return {
    friends,
    incoming: incoming.map(toRequest).filter((row): row is FriendRequestDTO => row !== null),
    outgoing: outgoing.map(toRequest).filter((row): row is FriendRequestDTO => row !== null),
  };
}

export async function sendFriendRequest(user: User, input: AddFriendInput): Promise<FriendsResponse> {
  let target: User | null = null;
  if (input.userId) target = await findUserById(input.userId);
  else if (input.email) target = await findUserByEmail(normalizeEmail(input.email));
  else if (input.username) target = await findUserByUsername(input.username);
  if (!target) throw notFound("Account");
  if (target.id === user.id) throw badRequest("You can't send yourself a friend request.");

  const existing = await repo.findFriendshipBetween(user.id, target.id);
  if (existing) {
    if (existing.status === "accepted") throw conflict(`You're already friends with ${target.name}.`);
    if (existing.status === "blocked") throw forbidden("This person isn't accepting requests right now.");
    if (existing.status === "pending" && existing.requesterId === user.id) {
      throw conflict(`You already sent ${target.name} a friend request.`);
    }
    if (existing.status === "pending" && existing.addresseeId === user.id) {
      // The other side asked first: accept instead of stacking a second request.
      const accepted = await repo.updateFriendshipRow(existing.id, { status: "accepted", respondedAt: new Date() });
      await recordActivity({
        actorId: user.id,
        type: "friend.accepted",
        summary: `${user.name} and ${target.name} are now friends`,
        data: { friendshipId: accepted.id, friendId: target.id },
      });
      await notifyUser({
        userId: target.id,
        type: "friend.accepted",
        title: `${user.name} accepted your friend request`,
        body: `You and ${user.name} can now split expenses together.`,
        data: { friendId: user.id, summary: `${user.name} accepted your friend request` },
      });
      return listFriends(user);
    }
    // Declined earlier: start over with a clean pending row in the right direction.
    await repo.deleteFriendshipRow(existing.id);
  }

  const created = await repo.createFriendshipRow({ requesterId: user.id, addresseeId: target.id });
  await recordActivity({
    actorId: user.id,
    type: "friend.requested",
    summary: `${user.name} sent ${target.name} a friend request`,
    data: { friendshipId: created.id, friendId: target.id },
  });
  await notifyUser({
    userId: target.id,
    type: "friend.requested",
    title: `${user.name} sent you a friend request`,
    body: "Accept it to split expenses directly.",
    data: { friendId: user.id, summary: `${user.name} sent you a friend request` },
  });
  return listFriends(user);
}

export async function acceptFriendRequest(user: User, friendshipId: string): Promise<FriendsResponse> {
  const friendship = await repo.findFriendshipById(friendshipId);
  if (!friendship || friendship.addresseeId !== user.id || friendship.status !== "pending") {
    throw notFound("Friend request");
  }
  const requester = await findUserById(friendship.requesterId);
  await repo.updateFriendshipRow(friendship.id, { status: "accepted", respondedAt: new Date() });
  await recordActivity({
    actorId: user.id,
    type: "friend.accepted",
    summary: `${user.name} accepted ${requester?.name ?? "a"} friend request`,
    data: { friendshipId: friendship.id, friendId: friendship.requesterId },
  });
  if (requester) {
    await notifyUser({
      userId: requester.id,
      type: "friend.accepted",
      title: `${user.name} accepted your friend request`,
      body: `You and ${user.name} can now split expenses together.`,
      data: { friendId: user.id, summary: `${user.name} accepted your friend request` },
    });
  }
  return listFriends(user);
}

export async function declineFriendRequest(user: User, friendshipId: string): Promise<FriendsResponse> {
  const friendship = await repo.findFriendshipById(friendshipId);
  if (!friendship || friendship.addresseeId !== user.id || friendship.status !== "pending") {
    throw notFound("Friend request");
  }
  const requester = await findUserById(friendship.requesterId);
  await repo.updateFriendshipRow(friendship.id, { status: "declined", respondedAt: new Date() });
  await recordActivity({
    actorId: user.id,
    type: "friend.declined",
    summary: `${user.name} declined ${requester?.name ?? "a"} friend request`,
    data: { friendshipId: friendship.id, friendId: friendship.requesterId },
  });
  return listFriends(user);
}

export async function removeFriend(user: User, otherUserId: string): Promise<FriendsResponse> {
  const other = await findUserById(otherUserId);
  if (!other) throw notFound("Account");
  const existing = await repo.findFriendshipBetween(user.id, other.id);
  if (!existing || existing.status !== "accepted") throw notFound("Friendship");
  await repo.deleteFriendshipBetween(user.id, other.id);
  await recordActivity({
    actorId: user.id,
    type: "friend.removed",
    summary: `${user.name} removed ${other.name} as a friend`,
    data: { friendId: other.id },
  });
  return listFriends(user);
}
