import type { User } from "@chipin/db";
import { friendships, users } from "@chipin/db";
import { and, desc, eq, inArray, or } from "drizzle-orm";
import { getDb } from "../db";

export type Friendship = typeof friendships.$inferSelect;

/** Friendships are directed rows (requester → addressee) with an accepted/pending status. */

export async function listFriendshipsForUser(userId: string): Promise<Friendship[]> {
  const db = getDb();
  return db
    .select()
    .from(friendships)
    .where(or(eq(friendships.requesterId, userId), eq(friendships.addresseeId, userId)))
    .orderBy(desc(friendships.createdAt));
}

export async function findFriendshipById(id: string): Promise<Friendship | null> {
  const db = getDb();
  const [row] = await db.select().from(friendships).where(eq(friendships.id, id)).limit(1);
  return row ?? null;
}

export async function findFriendshipBetween(a: string, b: string): Promise<Friendship | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
        and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function createFriendshipRow(input: {
  requesterId: string;
  addresseeId: string;
  status?: "pending" | "accepted" | "declined" | "blocked";
}): Promise<Friendship> {
  const db = getDb();
  const [row] = await db
    .insert(friendships)
    .values({ requesterId: input.requesterId, addresseeId: input.addresseeId, status: input.status ?? "pending" })
    .returning();
  if (!row) throw new Error("failed to create friendship");
  return row;
}

export async function updateFriendshipRow(
  id: string,
  patch: { status?: "pending" | "accepted" | "declined" | "blocked"; respondedAt?: Date | null },
): Promise<Friendship> {
  const db = getDb();
  const [row] = await db.update(friendships).set(patch).where(eq(friendships.id, id)).returning();
  if (!row) throw new Error("friendship not found");
  return row;
}

export async function deleteFriendshipRow(id: string): Promise<void> {
  const db = getDb();
  await db.delete(friendships).where(eq(friendships.id, id));
}

/** Removes both directions so a removed friend can re-request cleanly. */
export async function deleteFriendshipBetween(a: string, b: string): Promise<void> {
  const db = getDb();
  await db
    .delete(friendships)
    .where(
      or(
        and(eq(friendships.requesterId, a), eq(friendships.addresseeId, b)),
        and(eq(friendships.requesterId, b), eq(friendships.addresseeId, a)),
      ),
    );
}

export async function findUsersByIds(ids: readonly string[]): Promise<Map<string, User>> {
  const out = new Map<string, User>();
  if (ids.length === 0) return out;
  const db = getDb();
  const rows = await db.select().from(users).where(inArray(users.id, [...new Set(ids)]));
  for (const row of rows) out.set(row.id, row);
  return out;
}
