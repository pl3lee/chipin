import { and, count, desc, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";
import {
  agentClaimAttempts,
  agentEvents,
  agentRegistrations,
  agentTokens,
  type AgentRegistration,
  type AgentToken,
} from "@chipin/db";

export type AgentClaimAttempt = typeof agentClaimAttempts.$inferSelect;
import { getDb } from "../db";

export type Registration = AgentRegistration;
export type ClaimAttempt = AgentClaimAttempt;
export type AccessTokenRow = AgentToken;

export interface CreateRegistrationInput {
  type: Registration["type"];
  status?: Registration["status"];
  userId?: string | null;
  email?: string | null;
  clientName?: string | null;
  clientVersion?: string | null;
  userAgent?: string | null;
  claimTokenHash?: string | null;
  claimExpiresAt?: Date | null;
  metadata?: Record<string, unknown>;
}

export interface CreateClaimAttemptInput {
  registrationId: string;
  userCodeHash: string;
  attemptTokenHash: string;
  email?: string | null;
  expiresAt: Date;
}

export interface CreateAccessTokenInput {
  registrationId: string;
  userId: string | null;
  tokenHash: string;
  scopes: string[];
  expiresAt: Date;
}

/* --------------------------------------------------------------- registrations */

export async function createRegistration(input: CreateRegistrationInput): Promise<Registration> {
  const [row] = await getDb()
    .insert(agentRegistrations)
    .values({
      type: input.type,
      status: input.status ?? "pending_claim",
      userId: input.userId ?? null,
      email: input.email ?? null,
      clientName: input.clientName ?? null,
      clientVersion: input.clientVersion ?? null,
      userAgent: input.userAgent ?? null,
      claimTokenHash: input.claimTokenHash ?? null,
      claimExpiresAt: input.claimExpiresAt ?? null,
      metadata: input.metadata ?? {},
    })
    .returning();
  if (!row) throw new Error("Failed to create agent registration");
  return row;
}

export async function findRegistrationById(id: string): Promise<Registration | null> {
  const [row] = await getDb().select().from(agentRegistrations).where(eq(agentRegistrations.id, id)).limit(1);
  return row ?? null;
}

export async function findRegistrationByClaimTokenHash(hash: string): Promise<Registration | null> {
  const [row] = await getDb()
    .select()
    .from(agentRegistrations)
    .where(eq(agentRegistrations.claimTokenHash, hash))
    .limit(1);
  return row ?? null;
}

/** Look up an identity_assertion registration by the upstream provider's (iss, sub) pair. */
export async function findRegistrationByProvider(provider: string, subject: string): Promise<Registration | null> {
  const [row] = await getDb()
    .select()
    .from(agentRegistrations)
    .where(
      and(
        eq(agentRegistrations.type, "identity_assertion"),
        sql`${agentRegistrations.metadata}->>'provider' = ${provider}`,
        sql`${agentRegistrations.metadata}->>'subject' = ${subject}`,
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function setIdentityAssertionJti(registrationId: string, jti: string | null): Promise<void> {
  await getDb().update(agentRegistrations).set({ identityAssertionJti: jti }).where(eq(agentRegistrations.id, registrationId));
}

/**
 * Bind the registration to a human. The claim token hash is kept until the claim window closes so
 * the agent can still pick up its token (and retry a lost poll response) after the ceremony.
 */
export async function markRegistrationClaimed(registrationId: string, userId: string): Promise<void> {
  await getDb()
    .update(agentRegistrations)
    .set({ status: "active", userId, identityAssertionJti: null })
    .where(eq(agentRegistrations.id, registrationId));
}

/** The claim window closed. The claim token hash stays so /claim can answer 410 instead of "unknown". */
export async function markRegistrationExpired(registrationId: string): Promise<void> {
  await getDb()
    .update(agentRegistrations)
    .set({ status: "expired" })
    .where(and(eq(agentRegistrations.id, registrationId), eq(agentRegistrations.status, "pending_claim")));
}

/** Revoked registrations keep their claim token hash so the token endpoint can answer invalid_grant. */
export async function revokeRegistrationRow(registrationId: string, at = new Date()): Promise<void> {
  await getDb()
    .update(agentRegistrations)
    .set({ status: "revoked", revokedAt: at })
    .where(eq(agentRegistrations.id, registrationId));
}

export async function setClaimToken(registrationId: string, hash: string, expiresAt: Date): Promise<void> {
  await getDb()
    .update(agentRegistrations)
    .set({ claimTokenHash: hash, claimExpiresAt: expiresAt })
    .where(eq(agentRegistrations.id, registrationId));
}

/** Bind the registration to an email for the claim ceremony. False when it is already bound elsewhere. */
export async function bindRegistrationEmail(registrationId: string, email: string): Promise<boolean> {
  const [row] = await getDb()
    .update(agentRegistrations)
    .set({ email })
    .where(and(eq(agentRegistrations.id, registrationId), isNull(agentRegistrations.email)))
    .returning({ id: agentRegistrations.id });
  if (row) return true;
  const existing = await findRegistrationById(registrationId);
  return existing?.email === email;
}

export async function touchRegistration(registrationId: string, at = new Date()): Promise<void> {
  await getDb().update(agentRegistrations).set({ lastUsedAt: at }).where(eq(agentRegistrations.id, registrationId));
}

export async function listRegistrationsForUser(userId: string): Promise<Registration[]> {
  return getDb()
    .select()
    .from(agentRegistrations)
    .where(eq(agentRegistrations.userId, userId))
    .orderBy(desc(agentRegistrations.createdAt));
}

/* --------------------------------------------------------------- claim attempts */

export async function createClaimAttempt(input: CreateClaimAttemptInput): Promise<ClaimAttempt> {
  const [row] = await getDb()
    .insert(agentClaimAttempts)
    .values({
      registrationId: input.registrationId,
      userCodeHash: input.userCodeHash,
      attemptTokenHash: input.attemptTokenHash,
      email: input.email ?? null,
      expiresAt: input.expiresAt,
    })
    .returning();
  if (!row) throw new Error("Failed to create agent claim attempt");
  return row;
}

export async function findClaimAttemptByTokenHash(hash: string): Promise<ClaimAttempt | null> {
  const [row] = await getDb()
    .select()
    .from(agentClaimAttempts)
    .where(eq(agentClaimAttempts.attemptTokenHash, hash))
    .limit(1);
  return row ?? null;
}

export async function findClaimAttemptById(id: string): Promise<ClaimAttempt | null> {
  const [row] = await getDb().select().from(agentClaimAttempts).where(eq(agentClaimAttempts.id, id)).limit(1);
  return row ?? null;
}

export async function findLatestClaimAttempt(registrationId: string): Promise<ClaimAttempt | null> {
  const [row] = await getDb()
    .select()
    .from(agentClaimAttempts)
    .where(eq(agentClaimAttempts.registrationId, registrationId))
    .orderBy(desc(agentClaimAttempts.createdAt))
    .limit(1);
  return row ?? null;
}

export async function expirePendingClaimAttempts(registrationId: string, at = new Date()): Promise<void> {
  await getDb()
    .update(agentClaimAttempts)
    .set({ status: "expired" })
    .where(
      and(
        eq(agentClaimAttempts.registrationId, registrationId),
        eq(agentClaimAttempts.status, "pending"),
        lt(agentClaimAttempts.expiresAt, at),
      ),
    );
}

export async function cancelPendingClaimAttempts(registrationId: string): Promise<void> {
  await getDb()
    .update(agentClaimAttempts)
    .set({ status: "cancelled" })
    .where(and(eq(agentClaimAttempts.registrationId, registrationId), eq(agentClaimAttempts.status, "pending")));
}

export async function markClaimAttemptExpired(attemptId: string): Promise<void> {
  await getDb()
    .update(agentClaimAttempts)
    .set({ status: "expired" })
    .where(and(eq(agentClaimAttempts.id, attemptId), eq(agentClaimAttempts.status, "pending")));
}

export async function completeClaimAttempt(attemptId: string, userId: string, at = new Date()): Promise<void> {
  await getDb()
    .update(agentClaimAttempts)
    .set({ status: "completed", completedAt: at, userId })
    .where(and(eq(agentClaimAttempts.id, attemptId), eq(agentClaimAttempts.status, "pending")));
}

export async function recordClaimPoll(attemptId: string, at = new Date()): Promise<void> {
  await getDb().update(agentClaimAttempts).set({ lastPolledAt: at }).where(eq(agentClaimAttempts.id, attemptId));
}

/* --------------------------------------------------------------- access tokens */

export async function createAccessToken(input: CreateAccessTokenInput): Promise<AccessTokenRow> {
  const [row] = await getDb()
    .insert(agentTokens)
    .values({
      registrationId: input.registrationId,
      userId: input.userId,
      tokenHash: input.tokenHash,
      scopes: input.scopes,
      expiresAt: input.expiresAt,
    })
    .returning();
  if (!row) throw new Error("Failed to create agent access token");
  return row;
}

export async function findAccessTokenByHash(hash: string): Promise<AccessTokenRow | null> {
  const [row] = await getDb().select().from(agentTokens).where(eq(agentTokens.tokenHash, hash)).limit(1);
  return row ?? null;
}

export async function revokeTokensForRegistration(registrationId: string, at = new Date()): Promise<number> {
  const rows = await getDb()
    .update(agentTokens)
    .set({ revokedAt: at })
    .where(and(eq(agentTokens.registrationId, registrationId), isNull(agentTokens.revokedAt)))
    .returning({ id: agentTokens.id });
  return rows.length;
}

export async function revokeAccessTokenByHash(hash: string, at = new Date()): Promise<AccessTokenRow | null> {
  const [row] = await getDb()
    .update(agentTokens)
    .set({ revokedAt: at })
    .where(and(eq(agentTokens.tokenHash, hash), isNull(agentTokens.revokedAt)))
    .returning();
  return row ?? null;
}

export async function touchAccessToken(tokenId: string, at = new Date()): Promise<void> {
  await getDb().update(agentTokens).set({ lastUsedAt: at }).where(eq(agentTokens.id, tokenId));
}

/* --------------------------------------------------------------- audit (agent_events) */

export interface AgentEventInput {
  registrationId: string | null;
  userId?: string | null;
  action: string;
  tool?: string | null;
  payload?: Record<string, unknown>;
}

export async function insertAgentEvent(input: AgentEventInput): Promise<void> {
  await getDb()
    .insert(agentEvents)
    .values({
      registrationId: input.registrationId,
      userId: input.userId ?? null,
      action: input.action,
      tool: input.tool ?? null,
      payload: input.payload ?? {},
    });
}

export async function listAgentEvents(registrationId: string, limit = 10): Promise<AgentEventRow[]> {
  return getDb()
    .select({
      id: agentEvents.id,
      action: agentEvents.action,
      tool: agentEvents.tool,
      createdAt: agentEvents.createdAt,
    })
    .from(agentEvents)
    .where(eq(agentEvents.registrationId, registrationId))
    .orderBy(desc(agentEvents.createdAt))
    .limit(limit);
}

export interface AgentEventRow {
  id: string;
  action: string;
  tool: string | null;
  createdAt: Date;
}

export async function countAgentEventsByRegistration(registrationIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (registrationIds.length === 0) return out;
  const rows = await getDb()
    .select({ registrationId: agentEvents.registrationId, total: count() })
    .from(agentEvents)
    .where(inArray(agentEvents.registrationId, registrationIds))
    .groupBy(agentEvents.registrationId);
  for (const row of rows) {
    if (row.registrationId) out.set(row.registrationId, Number(row.total));
  }
  return out;
}

export async function countEventsSince(registrationId: string, since: Date): Promise<number> {
  const [row] = await getDb()
    .select({ total: count() })
    .from(agentEvents)
    .where(and(eq(agentEvents.registrationId, registrationId), gt(agentEvents.createdAt, since)));
  return Number(row?.total ?? 0);
}
