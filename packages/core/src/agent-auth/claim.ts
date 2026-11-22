import { z } from "zod";
import type { AgentClaimViewDTO } from "@chipin/contracts";
import { timingSafeEqualString, sha256 } from "../crypto";
import { eq } from "drizzle-orm";
import { users } from "@chipin/db";
import { getDb } from "../db";
import { CLAIM_INTERVAL_SECONDS, POST_CLAIM_SCOPES } from "./config";
import { AgentAuthError, claimExpired, expiredToken, forbiddenClaim, invalidGrant, invalidToken } from "./errors";
import { startClaimAttempt } from "./ceremony";
import {
  bindRegistrationEmail,
  cancelPendingClaimAttempts,
  completeClaimAttempt,
  expirePendingClaimAttempts,
  findClaimAttemptByTokenHash,
  findLatestClaimAttempt,
  findRegistrationByClaimTokenHash,
  findRegistrationById,
  insertAgentEvent,
  markClaimAttemptExpired,
  markRegistrationClaimed,
  markRegistrationExpired,
  recordClaimPoll,
  revokeTokensForRegistration,
  type Registration,
} from "./repo";
import { issueAccessToken, mintIdentityAssertion, tokenResponse } from "./tokens";
import type { ClaimPollResult } from "./types";
import { recordAgentActivity } from "./activity";

export const startClaimSchema = z.object({
  claim_token: z.string().min(20).max(200),
  email: z.string().trim().toLowerCase().email().optional(),
});
export type StartClaimInput = z.infer<typeof startClaimSchema>;

export interface StartClaimResponse {
  registration_id: string;
  claim_attempt_id: string;
  status: "initiated";
  expires_at: string;
  registration_type: Registration["type"];
  claim_attempt: {
    user_code: string;
    expires_in: number;
    verification_uri: string;
    interval: number;
  };
}

async function findOpenByClaimToken(claimToken: string): Promise<Registration | null> {
  const registration = await findRegistrationByClaimTokenHash(sha256(claimToken));
  if (!registration) return null;
  if (registration.revokedAt || registration.status === "revoked") return null;
  return registration;
}

async function loadByClaimToken(claimToken: string): Promise<Registration> {
  const registration = await findOpenByClaimToken(claimToken);
  if (!registration) throw invalidToken("Unknown claim token, or the registration was revoked.");
  return registration;
}

/** `POST /agent/identity/claim` — mint a fresh user code for an open claim window. */
export async function startClaim(input: StartClaimInput): Promise<StartClaimResponse> {
  const registration = await loadByClaimToken(input.claim_token);
  if (registration.status === "active") {
    throw new AgentAuthError("conflict", "This agent has already been claimed.", 409);
  }
  if (registration.status === "expired" || !registration.claimExpiresAt || registration.claimExpiresAt <= new Date()) {
    await markRegistrationExpired(registration.id);
    throw claimExpired();
  }
  if (input.email) {
    const bound = await bindRegistrationEmail(registration.id, input.email);
    if (!bound) {
      throw new AgentAuthError(
        "invalid_request",
        "This claim is bound to a different email address. Start a new registration.",
        400,
      );
    }
  }
  await expirePendingClaimAttempts(registration.id);
  const { ceremony, attempt } = await startClaimAttempt(registration, input.email ?? registration.email ?? null);
  await insertAgentEvent({
    registrationId: registration.id,
    action: "claim.initiated",
    payload: { claimAttemptId: attempt.id },
  });
  return {
    registration_id: registration.id,
    claim_attempt_id: attempt.id,
    status: "initiated",
    expires_at: attempt.expiresAt.toISOString(),
    registration_type: registration.type,
    claim_attempt: ceremony,
  };
}

/** Claim page data. Never contains the user code or any token. */
export async function getClaimView(attemptToken: string): Promise<AgentClaimViewDTO | null> {
  const attempt = await findClaimAttemptByTokenHash(sha256(attemptToken));
  if (!attempt) return null;
  const registration = await findRegistrationById(attempt.registrationId);
  if (!registration) return null;
  let claimedBy: { id: string; name: string } | null = null;
  if (attempt.userId) {
    const [user] = await getDb()
      .select({ id: users.id, name: users.name })
      .from(users)
      .where(eq(users.id, attempt.userId))
      .limit(1);
    if (user) claimedBy = { id: user.id, name: user.name };
  }
  let status: AgentClaimViewDTO["status"] = attempt.status;
  if (registration.revokedAt || registration.status === "revoked") status = "cancelled";
  else if (attempt.status === "pending" && attempt.expiresAt < new Date()) status = "expired";
  return {
    registrationId: registration.id,
    status,
    clientName: registration.clientName,
    requestedScopes: registration.scopePostClaim.length > 0 ? registration.scopePostClaim : POST_CLAIM_SCOPES,
    emailHint: attempt.email ?? registration.email ?? null,
    expiresAt: attempt.expiresAt.toISOString(),
    userCodeRequired: status === "pending",
    alreadyClaimedBy: claimedBy,
  };
}

export interface CompleteClaimInput {
  attemptToken: string;
  userCode: string;
  userId: string;
}

export interface CompleteClaimResult {
  registrationId: string;
  clientName: string | null;
  registrationType: Registration["type"];
}

/**
 * Human side of the ceremony: verify the 6-digit code, bind the registration to the signed-in user
 * and revoke any pre-claim tokens.
 */
export async function completeClaim(input: CompleteClaimInput): Promise<CompleteClaimResult> {
  const attempt = await findClaimAttemptByTokenHash(sha256(input.attemptToken));
  if (!attempt) throw new AgentAuthError("not_found", "Claim attempt not found", 404);
  const registration = await findRegistrationById(attempt.registrationId);
  if (!registration) throw new AgentAuthError("not_found", "Claim attempt not found", 404);

  if (registration.revokedAt || registration.status === "revoked") {
    throw claimExpired("This agent registration was revoked. Start a new registration.");
  }
  if (attempt.status === "completed") {
    throw new AgentAuthError("conflict", "This claim was already completed.", 409);
  }
  if (registration.status === "active") {
    throw new AgentAuthError("conflict", "This agent has already been claimed.", 409);
  }
  if (!registration.claimExpiresAt || registration.claimExpiresAt <= new Date()) {
    await markRegistrationExpired(registration.id);
    throw claimExpired();
  }
  if (attempt.status !== "pending") {
    throw claimExpired("This claim attempt is no longer open. Ask the agent for a new code.");
  }
  if (attempt.expiresAt <= new Date()) {
    await markClaimAttemptExpired(attempt.id);
    throw expiredToken("That code has expired. Ask the agent to start a new claim.");
  }
  if (registration.email && attempt.email && registration.email !== attempt.email) {
    throw forbiddenClaim("This claim is bound to a different email address.");
  }
  if (!timingSafeEqualString(sha256(input.userCode), attempt.userCodeHash)) {
    throw new AgentAuthError("invalid_grant", "That code does not match. Check the code the agent showed you.", 400);
  }

  await completeClaimAttempt(attempt.id, input.userId);
  await markRegistrationClaimed(registration.id, input.userId);
  const revoked = await revokeTokensForRegistration(registration.id);
  await cancelPendingClaimAttempts(registration.id);

  await insertAgentEvent({
    registrationId: registration.id,
    userId: input.userId,
    action: "registration.claimed",
    payload: { clientName: registration.clientName, type: registration.type, revokedTokens: revoked },
  });
  await recordAgentActivity({
    userId: input.userId,
    registrationId: registration.id,
    type: "agent.connected",
    title: "An agent connected to your account",
    body: registration.clientName
      ? `${registration.clientName} can now act on your behalf.`
      : "A new agent was connected and can now act on your behalf.",
    data: { registrationId: registration.id, clientName: registration.clientName, type: registration.type },
  });

  return { registrationId: registration.id, clientName: registration.clientName, registrationType: registration.type };
}

/** Token endpoint polling for the claim grant. */
export async function pollClaim(claimToken: string): Promise<ClaimPollResult> {
  const registration = await findOpenByClaimToken(claimToken);
  if (!registration) {
    throw invalidGrant("This claim token is unknown or the registration was revoked. Register again.");
  }

  if (
    registration.status === "expired" ||
    !registration.claimExpiresAt ||
    registration.claimExpiresAt <= new Date()
  ) {
    await markRegistrationExpired(registration.id);
    return { kind: "expired_token", message: "The claim window closed. Register the agent again." };
  }

  const attempt = await findLatestClaimAttempt(registration.id);
  if (!attempt) {
    return { kind: "authorization_pending", interval: CLAIM_INTERVAL_SECONDS };
  }

  if (attempt.status === "completed") {
    if (!attempt.userId) throw invalidGrant("The claim has no bound user. Start a new registration.");
    const assertion = await mintIdentityAssertion(registration, {
      scopes: POST_CLAIM_SCOPES,
      emailVerified: Boolean(registration.email),
    });
    const issued = await issueAccessToken({
      registration,
      userId: attempt.userId,
      scopes: POST_CLAIM_SCOPES,
    });
    return { kind: "token", body: tokenResponse({ issued, assertion }), registration, userId: attempt.userId };
  }

  if (attempt.status === "pending") {
    if (attempt.expiresAt <= new Date()) {
      await markClaimAttemptExpired(attempt.id);
      return { kind: "expired_token", message: "The user code expired. Start a new claim attempt." };
    }
    const last = attempt.lastPolledAt?.getTime() ?? 0;
    if (last > 0 && Date.now() - last < CLAIM_INTERVAL_SECONDS * 1000) {
      await recordClaimPoll(attempt.id);
      return { kind: "slow_down", interval: CLAIM_INTERVAL_SECONDS };
    }
    await recordClaimPoll(attempt.id);
    return { kind: "authorization_pending", interval: CLAIM_INTERVAL_SECONDS };
  }

  return { kind: "expired_token", message: "The user code is no longer valid." };
}
