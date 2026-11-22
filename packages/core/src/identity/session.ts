import { publicBaseUrl } from "../db";
import { randomToken, sha256 } from "../crypto";
import { unauthorized } from "../errors";
import * as repo from "./repo";

export const SESSION_COOKIE = "chipin_session";
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export interface SessionCookieOptions {
  httpOnly: true;
  sameSite: "lax";
  secure: boolean;
  path: "/";
  maxAge: number;
}

export interface NewSessionToken {
  /** Raw bearer value; only ever sent to the browser. */
  token: string;
  /** SHA-256 of the token; the only thing the database stores. */
  tokenHash: string;
}

export function newSessionToken(): NewSessionToken {
  const token = randomToken(32);
  return { token, tokenHash: sha256(token) };
}

export function sessionExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + SESSION_TTL_MS);
}

export function isSessionExpired(expiresAt: Date, now: Date = new Date()): boolean {
  return expiresAt.getTime() <= now.getTime();
}

/** secure cookies only when the public origin is https (localhost stays usable). */
export function sessionCookieOptions(baseUrl: string = publicBaseUrl()): SessionCookieOptions {
  return {
    httpOnly: true,
    sameSite: "lax",
    secure: baseUrl.startsWith("https://"),
    path: "/",
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
  };
}

export interface CreatedSession {
  id: string;
  token: string;
  expiresAt: Date;
}

export async function createSession(input: {
  userId: string;
  userAgent?: string | null;
  ip?: string | null;
  now?: Date;
}): Promise<CreatedSession> {
  const now = input.now ?? new Date();
  const expiresAt = sessionExpiresAt(now);
  const { token, tokenHash } = newSessionToken();
  const row = await repo.insertSessionRow({
    userId: input.userId,
    tokenHash,
    expiresAt,
    userAgent: input.userAgent ?? null,
    ip: input.ip ?? null,
  });
  return { id: row.id, token, expiresAt };
}

export async function destroySession(sessionId: string): Promise<void> {
  await repo.deleteSessionRow(sessionId);
}

export async function destroySessionByToken(token: string): Promise<void> {
  await repo.deleteSessionRowByHash(sha256(token));
}

/** Revokes every other device's session for this user. Returns how many were killed. */
export async function destroyOtherSessions(userId: string, keepSessionId: string | null): Promise<number> {
  return repo.deleteSessionRowsForUser(userId, { exceptSessionId: keepSessionId });
}

export function requireSessionId(sessionId: string | null): string {
  if (!sessionId) throw unauthorized("This action needs a signed-in browser session");
  return sessionId;
}
