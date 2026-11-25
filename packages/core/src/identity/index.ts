import type {
  LoginInput,
  RegisterInput,
  SessionResponse,
  SimpleLoginInput,
  UpdateProfileInput,
  UserDTO,
} from "@chipin/contracts";
import type { User } from "@chipin/db";
import { agentRegistrations, budgets, emailTokens, notifications, savedSearches, users } from "@chipin/db";
import { eq } from "drizzle-orm";
import { toUserDTO } from "../auth/index";
import { getDb, publicBaseUrl } from "../db";
import { randomToken } from "../crypto";
import { sendMail } from "../email/index";
import { resetPasswordTemplate, verifyEmailTemplate } from "../email/templates";
import { buildEntitlements, requirePro } from "../entitlements";
import { AppError, badRequest, conflict, forbidden, unauthorized } from "../errors";
import { assertPasswordAuthEnabled, assertSimpleAuthEnabled } from "./auth-mode";
import { hashPassword, verifyPassword } from "./password";
import { assertLoginAllowed, assertRegisterAllowed } from "./rate-limit";
import * as repo from "./repo";
import { createSession, destroyOtherSessions, destroySession } from "./session";
import { startOfDayInZone } from "./time";
import { RESET_TOKEN_TTL_MS, VERIFY_TOKEN_TTL_MS, consumeEmailToken, issueEmailToken } from "./tokens";
import { displayNameForUsername, validateUsername } from "./username";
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
import { joinGroupWithToken } from "../groups/index";

export * from "./password";
export * from "./session";
export * from "./rate-limit";
export * from "./tokens";
export * from "./time";
export * from "./google";
export * from "./export";
export * from "./auth-mode";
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

/* ------------------------------------------------------------------ signup */

export async function register(
  input: RegisterInput,
  meta: ClientMeta,
  options: { now?: Date } = {},
): Promise<AuthResult & { joinedGroupId: string | null }> {
  assertPasswordAuthEnabled();
  assertRegisterAllowed(meta.ip);
  const email = repo.normalizeEmail(input.email);
  if (await repo.findUserByEmail(email)) {
    throw conflict("An account with that email already exists. Sign in instead.");
  }
  const passwordHash = await hashPassword(input.password);
  let user: User;
  try {
    user = await repo.createUser({ name: input.name, email, passwordHash });
  } catch (error) {
    if (isUniqueViolation(error)) throw conflict("An account with that email already exists. Sign in instead.");
    throw error;
  }

  const verification = await issueEmailToken({
    userId: user.id,
    purpose: "verify_email",
    ttlMs: VERIFY_TOKEN_TTL_MS,
    now: options.now,
  });
  const template = verifyEmailTemplate(verification.token);
  await sendMail({ to: user.email ?? email, subject: template.subject, body: template.body, html: template.html });

  let joinedGroupId: string | null = null;
  if (input.inviteToken) {
    try {
      const joined = await joinGroupWithToken({ user, token: input.inviteToken });
      joinedGroupId = joined.group.id;
    } catch (error) {
      if (process.env.NODE_ENV !== "test") {
        console.warn("[identity] invite token rejected at signup:", error instanceof Error ? error.message : error);
      }
    }
  }

  const session = await createSession({ userId: user.id, userAgent: meta.userAgent, ip: meta.ip, now: options.now });
  return {
    token: session.token,
    sessionId: session.id,
    session: await buildSessionResponse(user),
    joinedGroupId,
  };
}

/* ------------------------------------------------------------------- login */

export async function login(
  input: LoginInput,
  meta: ClientMeta,
  options: { now?: Date } = {},
): Promise<AuthResult> {
  assertPasswordAuthEnabled();
  const email = repo.normalizeEmail(input.email);
  assertLoginAllowed(meta.ip, email);
  const user = await repo.findUserByEmail(email);
  if (!user) throw unauthorized("Email or password is incorrect.");
  if (!user.passwordHash) {
    if (user.googleSub) {
      throw badRequest("This account signs in with Google. Use the Google button instead.");
    }
    throw unauthorized("Email or password is incorrect.");
  }
  const valid = await verifyPassword(input.password, user.passwordHash);
  if (!valid) throw unauthorized("Email or password is incorrect.");

  const session = await createSession({ userId: user.id, userAgent: meta.userAgent, ip: meta.ip, now: options.now });
  await repo.touchLastActive(user.id);
  return { token: session.token, sessionId: session.id, session: await buildSessionResponse(user) };
}

/* -------------------------------------------------------------- simple auth */

export interface SimpleAuthResult extends AuthResult {
  /** True when this call created the account (201), false when it reused one (200). */
  created: boolean;
  joinedGroupId: string | null;
}

/**
 * Username-only sign-in for demo/testing deployments (AUTH_MODE=simple).
 * Find-or-create by lower(username) — no password, no email, plan free. An optional
 * inviteToken joins the group, reconciling any guest membership for that account.
 */
export async function simpleLogin(
  input: SimpleLoginInput,
  meta: ClientMeta,
  options: { now?: Date } = {},
): Promise<SimpleAuthResult> {
  assertSimpleAuthEnabled();
  const username = validateUsername(input.username);

  let user = await repo.findUserByUsername(username);
  let created = false;
  if (!user) {
    try {
      user = await repo.createUser({
        name: displayNameForUsername(input.username),
        username,
        email: null,
        passwordHash: null,
        emailVerifiedAt: null,
      });
      created = true;
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Two tabs typed the same new handle at once: the winner created it, we reuse it.
      user = await repo.findUserByUsername(username);
      if (!user) throw error;
    }
  }

  let joinedGroupId: string | null = null;
  if (input.inviteToken) {
    try {
      const joined = await joinGroupWithToken({ user, token: input.inviteToken });
      joinedGroupId = joined.group.id;
    } catch (error) {
      if (process.env.NODE_ENV !== "test") {
        console.warn("[identity] invite token rejected at simple sign-in:", error instanceof Error ? error.message : error);
      }
    }
  }

  const session = await createSession({ userId: user.id, userAgent: meta.userAgent, ip: meta.ip, now: options.now });
  await repo.touchLastActive(user.id);
  return {
    token: session.token,
    sessionId: session.id,
    session: await buildSessionResponse(user),
    created,
    joinedGroupId,
  };
}

export async function logout(sessionId: string | null): Promise<{ ok: true }> {
  if (sessionId) await destroySession(sessionId);
  return { ok: true };
}

/* -------------------------------------------------------- email verification */

export async function verifyEmail(token: string): Promise<{ ok: true }> {
  const { userId } = await consumeEmailToken({ token, purpose: "verify_email" });
  const user = await repo.findUserById(userId);
  if (!user) throw unauthorized("Your account no longer exists");
  if (!user.emailVerifiedAt) await repo.updateUserRow(userId, { emailVerifiedAt: new Date() });
  return { ok: true };
}

/* ------------------------------------------------------------ password reset */

export async function requestPasswordReset(emailInput: string): Promise<{ ok: true }> {
  assertPasswordAuthEnabled();
  const email = repo.normalizeEmail(emailInput);
  const user = await repo.findUserByEmail(email);
  if (user?.email) {
    const { token } = await issueEmailToken({ userId: user.id, purpose: "reset_password", ttlMs: RESET_TOKEN_TTL_MS });
    const template = resetPasswordTemplate(token);
    await sendMail({ to: user.email, subject: template.subject, body: template.body, html: template.html });
  }
  // Same answer either way: never reveal which emails have accounts.
  return { ok: true };
}

export async function resetPassword(input: { token: string; password: string }): Promise<{ ok: true }> {
  assertPasswordAuthEnabled();
  const { userId } = await consumeEmailToken({ token: input.token, purpose: "reset_password" });
  const user = await repo.findUserById(userId);
  if (!user) throw unauthorized("Your account no longer exists");
  await repo.updateUserRow(userId, {
    passwordHash: await hashPassword(input.password),
    emailVerifiedAt: user.emailVerifiedAt ?? new Date(),
  });
  // A reset revokes every device, including whoever else may have had the old password.
  await repo.deleteSessionRowsForUser(userId);
  return { ok: true };
}

export async function changePassword(input: {
  userId: string;
  sessionId: string | null;
  currentPassword: string;
  newPassword: string;
}): Promise<{ ok: true; otherSessionsRevoked: number }> {
  assertPasswordAuthEnabled();
  const user = await loadUser(input.userId);
  if (!user.passwordHash) {
    throw badRequest("This account has no password yet. Use 'Forgot password' to set one.");
  }
  const valid = await verifyPassword(input.currentPassword, user.passwordHash);
  if (!valid) throw forbidden("Your current password is incorrect.");
  await repo.updateUserRow(user.id, { passwordHash: await hashPassword(input.newPassword) });
  const otherSessionsRevoked = await destroyOtherSessions(user.id, input.sessionId);
  return { ok: true, otherSessionsRevoked };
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
      passwordHash: null,
      googleSub: null,
      avatarUrl: null,
      avatarColor: "#726c5c",
      notificationPrefs: {},
    })
    .where(eq(users.id, userId));
  await Promise.all([
    destroyOtherSessions(userId, null),
    db.delete(emailTokens).where(eq(emailTokens.userId, userId)),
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
