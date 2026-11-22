import { randomToken, randomUserCode, sha256 } from "../crypto";
import { claimPageUrl, CLAIM_INTERVAL_SECONDS, USER_CODE_TTL_MS } from "./config";
import { createClaimAttempt, type ClaimAttempt, type Registration } from "./repo";
import type { ClaimCeremony } from "./types";

export interface StartedClaim {
  ceremony: ClaimCeremony;
  /** Returned to the agent exactly once; only the hash is stored. */
  attemptToken: string;
  attempt: ClaimAttempt;
}

/** Open a fresh user-code window for a registration (10 minutes, 5s poll interval). */
export async function startClaimAttempt(registration: Registration, email?: string | null): Promise<StartedClaim> {
  const userCode = randomUserCode();
  const attemptToken = randomToken(32);
  const expiresAt = new Date(Date.now() + USER_CODE_TTL_MS);
  const attempt = await createClaimAttempt({
    registrationId: registration.id,
    userCodeHash: sha256(userCode),
    attemptTokenHash: sha256(attemptToken),
    email: email ?? registration.email ?? null,
    expiresAt,
  });
  return {
    attemptToken,
    attempt,
    ceremony: {
      user_code: userCode,
      expires_in: Math.floor(USER_CODE_TTL_MS / 1000),
      verification_uri: claimPageUrl(attemptToken),
      interval: CLAIM_INTERVAL_SECONDS,
    },
  };
}
