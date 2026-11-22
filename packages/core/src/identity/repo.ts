import type { NewUser, User } from "@chipin/db";
import { emailTokens, oauthStates, sessions, users } from "@chipin/db";
import { and, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { getDb } from "../db";

/**
 * Identity persistence. Every query about users, sessions, email tokens and OAuth state
 * lives here so the use-cases in ./index.ts stay readable and testable.
 */

export const AVATAR_COLORS = ["#1f7a5a", "#b4552d", "#3b6ea5", "#7a5aa8", "#a8761f", "#2f7d7a", "#9a3f5f"];

export function avatarColorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) % 1_000_003;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length] ?? AVATAR_COLORS[0]!;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizeEmail(email)}`)
    .limit(1);
  return row ?? null;
}

/** Case-insensitive lookup by login handle. */
export async function findUserByUsername(username: string): Promise<User | null> {
  const db = getDb();
  const [row] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.username}) = ${username.trim().toLowerCase()}`)
    .limit(1);
  return row ?? null;
}

export async function findUserById(id: string): Promise<User | null> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

export async function findUserByGoogleSub(googleSub: string): Promise<User | null> {
  const db = getDb();
  const [row] = await db.select().from(users).where(eq(users.googleSub, googleSub)).limit(1);
  return row ?? null;
}

export interface CreateUserInput {
  name: string;
  /** Null for username-only (simple auth) accounts. */
  email?: string | null;
  username?: string | null;
  passwordHash?: string | null;
  googleSub?: string | null;
  avatarUrl?: string | null;
  emailVerifiedAt?: Date | null;
}

export async function createUser(input: CreateUserInput): Promise<User> {
  const db = getDb();
  const email = input.email ? normalizeEmail(input.email) : null;
  const username = input.username ? input.username.trim().toLowerCase() : null;
  const [row] = await db
    .insert(users)
    .values({
      name: input.name.trim(),
      email,
      username,
      passwordHash: input.passwordHash ?? null,
      googleSub: input.googleSub ?? null,
      avatarUrl: input.avatarUrl ?? null,
      emailVerifiedAt: input.emailVerifiedAt ?? null,
      avatarColor: avatarColorFor(username ?? email ?? input.name),
    })
    .returning();
  if (!row) throw new Error("failed to create user");
  return row;
}

export async function updateUserRow(id: string, patch: Partial<NewUser>): Promise<User> {
  const db = getDb();
  const [row] = await db
    .update(users)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(users.id, id))
    .returning();
  if (!row) throw new Error("user not found");
  return row;
}

export async function touchLastActive(id: string): Promise<void> {
  const db = getDb();
  await db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, id));
}

/* ----------------------------------------------------------------- sessions */

export async function insertSessionRow(input: {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  userAgent?: string | null;
  ip?: string | null;
}): Promise<{ id: string }> {
  const db = getDb();
  const [row] = await db
    .insert(sessions)
    .values({
      userId: input.userId,
      tokenHash: input.tokenHash,
      expiresAt: input.expiresAt,
      userAgent: input.userAgent?.slice(0, 400) ?? null,
      ip: input.ip?.slice(0, 100) ?? null,
    })
    .returning({ id: sessions.id });
  if (!row) throw new Error("failed to create session");
  return row;
}

export async function deleteSessionRow(id: string): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.id, id));
}

export async function deleteSessionRowByHash(tokenHash: string): Promise<void> {
  const db = getDb();
  await db.delete(sessions).where(eq(sessions.tokenHash, tokenHash));
}

export async function deleteSessionRowsForUser(userId: string, options: { exceptSessionId?: string | null } = {}): Promise<number> {
  const db = getDb();
  const where = options.exceptSessionId
    ? and(eq(sessions.userId, userId), ne(sessions.id, options.exceptSessionId))
    : eq(sessions.userId, userId);
  const rows = await db.delete(sessions).where(where).returning({ id: sessions.id });
  return rows.length;
}

/* ------------------------------------------------------------- email tokens */

export async function insertEmailTokenRow(input: {
  userId: string;
  purpose: "verify_email" | "reset_password";
  tokenHash: string;
  expiresAt: Date;
}): Promise<void> {
  const db = getDb();
  await db.insert(emailTokens).values(input);
}

/** Marks every outstanding token of this purpose as used, so only the newest link works. */
export async function invalidateEmailTokens(userId: string, purpose: "verify_email" | "reset_password"): Promise<void> {
  const db = getDb();
  await db
    .update(emailTokens)
    .set({ usedAt: new Date() })
    .where(and(eq(emailTokens.userId, userId), eq(emailTokens.purpose, purpose), isNull(emailTokens.usedAt)));
}

/**
 * Atomically consumes a token. Returns the owning user id, or null when the token is
 * unknown, already used or expired. Single-use is enforced by the WHERE clause, so two
 * concurrent requests can never both succeed.
 */
export async function consumeEmailTokenRow(
  tokenHash: string,
  purpose: "verify_email" | "reset_password",
  now: Date,
): Promise<{ userId: string } | null> {
  const db = getDb();
  const [row] = await db
    .update(emailTokens)
    .set({ usedAt: now })
    .where(
      and(
        eq(emailTokens.tokenHash, tokenHash),
        eq(emailTokens.purpose, purpose),
        isNull(emailTokens.usedAt),
        gt(emailTokens.expiresAt, now),
      ),
    )
    .returning({ userId: emailTokens.userId });
  return row ?? null;
}

/* -------------------------------------------------------------- oauth state */

export async function insertOauthStateRow(input: {
  stateHash: string;
  provider: string;
  redirectTo: string | null;
  expiresAt: Date;
}): Promise<void> {
  const db = getDb();
  await db.insert(oauthStates).values(input);
}

/** Single-use: the conditional update is what makes a replayed state fail. */
export async function consumeOauthStateRow(
  stateHash: string,
  now: Date,
): Promise<{ redirectTo: string | null } | null> {
  const db = getDb();
  const [row] = await db
    .update(oauthStates)
    .set({ consumedAt: now })
    .where(and(eq(oauthStates.stateHash, stateHash), isNull(oauthStates.consumedAt), gt(oauthStates.expiresAt, now)))
    .returning({ redirectTo: oauthStates.redirectTo });
  return row ?? null;
}
