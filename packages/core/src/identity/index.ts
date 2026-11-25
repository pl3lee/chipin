import type { SessionResponse, UpdateProfileInput, UserDTO } from "@chipin/contracts";
import type { User } from "@chipin/db";
import { agentRegistrations, budgets, notifications, savedSearches, users } from "@chipin/db";
import { eq } from "drizzle-orm";
import { toUserDTO } from "../auth/index";
import { getDb, publicBaseUrl } from "../db";
import { randomToken } from "../crypto";
import { buildEntitlements, requirePro } from "../entitlements";
import { AppError, badRequest, unauthorized } from "../errors";
import * as repo from "./repo";
import { createSession, destroyOtherSessions, destroySession } from "./session";
import { startOfDayInZone } from "./time";
import { countActiveGroups, countExpensesCreatedSince } from "./usage";
import { loadAccountExport, type AccountExport } from "./export";
import {
  buildAuthorizeUrl,
  consumeOauthState,
  createOauthState,
  exchangeCode,
  fetchUserInfo,
  googleConfig,
  googleNotConfigured,
  normalizeRedirectTo,
  type GoogleProfile,
  type GoogleConfig,
} from "./google";

export * from "./session";
export * from "./time";
export * from "./google";
export * from "./export";
export * from "./username";

export interface ClientMeta {
  ip: string;
  userAgent: string | null;
}

export interface AuthResult {
  /** Raw session token for the Set-Cookie header. Never put this in a JSON body. */
  token: string;
  sessionId: string;
  session: SessionResponse;
}

/** Postgres unique_violation, so concurrent signups cannot create two accounts. */
export function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505";
}

export async function buildSessionResponse(user: User, now: Date = new Date()): Promise<SessionResponse> {
  const [groupCount, expensesToday] = await Promise.all([
    countActiveGroups(user.id),
    countExpensesCreatedSince(user.id, startOfDayInZone(now, user.timezone || "UTC")),
  ]);
  return {
    user: toUserDTO(user),
    entitlements: buildEntitlements({ plan: user.plan, groups: groupCount, expensesToday }),
  };
}

export async function loadUser(userId: string): Promise<User> {
  const user = await repo.findUserById(userId);
  if (!user) throw unauthorized("Your account no longer exists");
  return user;
}

/** The signed-in identity as the UI sees it (user + entitlements). */
export async function currentSession(userId: string): Promise<SessionResponse> {
  return buildSessionResponse(await loadUser(userId));
}

export async function logout(sessionId: string | null): Promise<{ ok: true }> {
  if (sessionId) await destroySession(sessionId);
  return { ok: true };
}

/* -------------------------------------------------------------- google oauth */

export async function startGoogle(input: { redirectTo?: string | null; loginHint?: string | null }): Promise<{
  url: string;
}> {
  const config = googleConfig();
  if (!config) throw googleNotConfigured();
  const redirectTo = normalizeRedirectTo(input.redirectTo);
  const state = await createOauthState({ redirectTo });
  return { url: buildAuthorizeUrl({ state: state.state, config, loginHint: input.loginHint ?? null }) };
}

/**
 * A handle for an account that arrived through Google.
 *
 * Usernames are how people add each other and how the simple-auth box finds you, so a Google
 * account needs one too. The email local part is the obvious candidate; collisions get a suffix.
 */
async function uniqueUsernameFromEmail(email: string, name: string): Promise<string> {
  const local = (email.split("@")[0] ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .replace(/^[^a-z0-9]+/, "");
  const base = (local || name.toLowerCase().replace(/[^a-z0-9]/g, "") || "friend").slice(0, 24);
  const candidate = base.length >= 3 ? base : `${base}user`.slice(0, 24);
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const username = attempt === 0 ? candidate : `${candidate}-${attempt + 1}`;
    const existing = await repo.findUserByUsername(username);
    if (!existing) return username;
  }
  return `${candidate}-${Date.now().toString(36)}`;
}

/** Links by googleSub first, then by verified email, then creates a brand-new account. */
export async function upsertGoogleUser(profile: GoogleProfile): Promise<User> {
  const bySub = await repo.findUserByGoogleSub(profile.sub);
  if (bySub) {
    const patch: Parameters<typeof repo.updateUserRow>[1] = {};
    if (profile.emailVerified && !bySub.emailVerifiedAt) patch.emailVerifiedAt = new Date();
    if (profile.picture && !bySub.avatarUrl) patch.avatarUrl = profile.picture;
    return Object.keys(patch).length > 0 ? repo.updateUserRow(bySub.id, patch) : bySub;
  }

  const byEmail = await repo.findUserByEmail(profile.email);
  if (byEmail) {
    // Google verified this address, so it is safe to attach the Google subject to the account.
    return repo.updateUserRow(byEmail.id, {
      googleSub: profile.sub,
      emailVerifiedAt: byEmail.emailVerifiedAt ?? (profile.emailVerified ? new Date() : null),
      avatarUrl: byEmail.avatarUrl ?? profile.picture,
    });
  }

  const username = await uniqueUsernameFromEmail(profile.email, profile.name);
  try {
    return await repo.createUser({
      name: profile.name,
      username,
      email: profile.email,
      googleSub: profile.sub,
      avatarUrl: profile.picture,
      emailVerifiedAt: profile.emailVerified ? new Date() : null,
    });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    const raced = await repo.findUserByGoogleSub(profile.sub);
    if (raced) return raced;
    const racedByEmail = await repo.findUserByEmail(profile.email);
    if (racedByEmail) return repo.updateUserRow(racedByEmail.id, { googleSub: profile.sub });
    throw error;
  }
}

export async function finishGoogle(
  input: { code: string | null; state: string | null },
  meta: ClientMeta,
  deps: { config?: GoogleConfig | null; fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<{ token: string; sessionId: string; redirectTo: string; user: User }> {
  // Google is a real identity provider, so it works in simple mode too: the ledger still needs a
  // way in that is not "type any name you like".
  const config = deps.config === undefined ? googleConfig() : deps.config;
  if (!config) throw googleNotConfigured();
  if (!input.state) throw new AppError("invalid_token", "The Google sign-in state is missing.", 400);
  const { redirectTo } = await consumeOauthState({ state: input.state, now: deps.now });
  if (!input.code) throw badRequest("Google did not return a sign-in code. Start again.");
  const tokens = await exchangeCode({ code: input.code, config, fetchImpl: deps.fetchImpl });
  const profile = await fetchUserInfo({ accessToken: tokens.accessToken, fetchImpl: deps.fetchImpl });
  const user = await upsertGoogleUser(profile);
  const session = await createSession({ userId: user.id, userAgent: meta.userAgent, ip: meta.ip, now: deps.now });
  await repo.touchLastActive(user.id);
  return { token: session.token, sessionId: session.id, redirectTo, user };
}

export function googleCallbackUrl(): string {
  return process.env.GOOGLE_REDIRECT_URI?.trim() || `${publicBaseUrl()}/api/auth/google/callback`;
}

/* ------------------------------------------------------------------ profile */

export async function updateProfile(userId: string, input: UpdateProfileInput): Promise<SessionResponse> {
  const patch: Parameters<typeof repo.updateUserRow>[1] = {};
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.defaultCurrency !== undefined) patch.defaultCurrency = input.defaultCurrency.toUpperCase();
  if (input.locale !== undefined) patch.locale = input.locale;
  if (input.timezone !== undefined) patch.timezone = input.timezone;
  if (input.simplifyDebts !== undefined) patch.simplifyDebts = input.simplifyDebts;
  if (input.defaultSplitMethod !== undefined) patch.defaultSplitMethod = input.defaultSplitMethod;
  if (input.avatarColor !== undefined) patch.avatarColor = input.avatarColor;
  if (input.notificationPrefs !== undefined) {
    const current = await loadUser(userId);
    patch.notificationPrefs = { ...(current.notificationPrefs ?? {}), ...input.notificationPrefs };
  }
  const user = Object.keys(patch).length > 0 ? await repo.updateUserRow(userId, patch) : await loadUser(userId);
  return buildSessionResponse(user);
}

export async function setPlan(userId: string, plan: "pro" | "free"): Promise<SessionResponse> {
  const current = await loadUser(userId);
  const user = await repo.updateUserRow(userId, {
    plan,
    proSince: plan === "pro" ? (current.proSince ?? new Date()) : null,
  });
  return buildSessionResponse(user);
}

/** Sign out every other browser session for this user, keeping the current one. */
export async function revokeOtherSessions(
  userId: string,
  keepSessionId: string | null,
): Promise<{ ok: true; otherSessionsRevoked: number }> {
  const revoked = await destroyOtherSessions(userId, keepSessionId);
  return { ok: true, otherSessionsRevoked: revoked };
}

/**
 * Close an account without corrupting the shared ledger.
 *
 * Deleting the users row would cascade through group_members and take expense payer/share rows with
 * it, unbalancing every group the person touched. Instead the identity is scrubbed, sessions and
 * agent grants are revoked, and the member rows stay with a neutral display name so historical
 * expenses still add up.
 */
export async function deleteAccount(userId: string): Promise<{ ok: true }> {
  const db = getDb();
  const suffix = randomToken(8).replace(/[^a-z0-9]/gi, "").toLowerCase();
  await db
    .update(users)
    .set({
      name: "Deleted account",
      email: null,
      username: `deleted-${suffix}`,
      googleSub: null,
      avatarUrl: null,
      avatarColor: "#726c5c",
      notificationPrefs: {},
    })
    .where(eq(users.id, userId));
  await Promise.all([
    destroyOtherSessions(userId, null),
    db.delete(notifications).where(eq(notifications.userId, userId)),
    db.delete(budgets).where(eq(budgets.userId, userId)),
    db.delete(savedSearches).where(eq(savedSearches.userId, userId)),
    db.delete(agentRegistrations).where(eq(agentRegistrations.userId, userId)),
  ]);
  return { ok: true };
}

export async function exportAccount(userId: string): Promise<AccountExport> {
  const user = await loadUser(userId);
  requirePro(user, "canExport");
  return loadAccountExport(user);
}

export type { UserDTO };
