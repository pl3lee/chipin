import { sha256 } from "../crypto";
import { POST_CLAIM_SCOPES, PRE_CLAIM_SCOPES } from "./config";
import { invalidGrant } from "./errors";
import { notFound } from "../errors";
import {
  cancelPendingClaimAttempts,
  findRegistrationById,
  insertAgentEvent,
  revokeAccessTokenByHash,
  revokeRegistrationRow,
  revokeTokensForRegistration,
  type Registration,
} from "./repo";
import { verifyIdentityAssertion } from "./assertions";
import { issueAccessToken, tokenResponse, type TokenResponseBody } from "./tokens";
import { recordAgentActivity } from "./activity";

/**
 * Exchange a service-signed identity assertion for an access token (RFC 7523 jwt-bearer grant).
 * The assertion must carry the registration id in `sub` and the newest `jti` we issued.
 */
export async function jwtBearerGrant(assertion: string): Promise<{ body: TokenResponseBody; registration: Registration }> {
  const verified = await verifyIdentityAssertion(assertion);
  const registration = await findRegistrationById(verified.registrationId);
  if (!registration) throw invalidGrant("The identity assertion refers to an unknown registration.");
  if (registration.revokedAt || registration.status === "revoked") {
    throw invalidGrant("This agent registration was revoked.");
  }
  if (registration.status === "expired") {
    throw invalidGrant("This agent registration expired. Register the agent again.");
  }
  if (registration.identityAssertionJti !== verified.jti) {
    throw invalidGrant("This identity assertion has been superseded. Use the newest assertion.");
  }

  const claimed = registration.status === "active" && Boolean(registration.userId);
  const scopes = claimed ? POST_CLAIM_SCOPES : PRE_CLAIM_SCOPES;
  const issued = await issueAccessToken({ registration, userId: registration.userId, scopes });
  await insertAgentEvent({
    registrationId: registration.id,
    userId: registration.userId,
    action: "token.issued",
    payload: { grant: "jwt-bearer", scope: scopes, preClaim: !claimed },
  });
  return { body: tokenResponse({ issued }), registration };
}

/**
 * RFC 7009 revocation for an access token. Unknown tokens still return success so callers cannot
 * probe token existence.
 */
export async function revokeAccessToken(token: string): Promise<boolean> {
  const row = await revokeAccessTokenByHash(sha256(token));
  if (!row) return false;
  await insertAgentEvent({
    registrationId: row.registrationId,
    userId: row.userId,
    action: "token.revoked",
    payload: { tokenId: row.id },
  });
  return true;
}

export interface RevokedRegistration {
  registrationId: string;
  userId: string | null;
}

/** Revoke a registration, every token it minted and any pending claim (web `DELETE /api/agents/:id`). */
export async function revokeAgentRegistration(
  registrationId: string,
  actorUserId: string,
): Promise<RevokedRegistration> {
  const registration = await findRegistrationById(registrationId);
  // Do not leak whether someone else's registration exists.
  if (!registration || registration.userId !== actorUserId) {
    throw notFound("Agent connection");
  }
  if (registration.revokedAt) {
    return { registrationId: registration.id, userId: registration.userId };
  }
  await revokeRegistrationRow(registration.id);
  await revokeTokensForRegistration(registration.id);
  await cancelPendingClaimAttempts(registration.id);
  await insertAgentEvent({
    registrationId: registration.id,
    userId: actorUserId,
    action: "registration.revoked",
    payload: { clientName: registration.clientName },
  });
  await recordAgentActivity({
    userId: actorUserId,
    registrationId: registration.id,
    type: "agent.revoked",
    title: "An agent was disconnected",
    body: registration.clientName
      ? `${registration.clientName} can no longer act on your behalf.`
      : "An agent connection was revoked.",
    data: { registrationId: registration.id, clientName: registration.clientName },
  });
  return { registrationId: registration.id, userId: registration.userId };
}
