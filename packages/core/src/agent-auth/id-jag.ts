import { createRemoteJWKSet, decodeJwt, decodeProtectedHeader, jwtVerify, type JWTPayload } from "jose";
import { agentBaseUrl, ID_JAG_MAX_AUTH_AGE_SECONDS, resourceAudience } from "./config";
import { AgentAuthError } from "./errors";

export interface IdJagClaims extends JWTPayload {
  iss: string;
  sub: string;
  email?: string;
  email_verified?: boolean;
  phone_number?: string;
  phone_number_verified?: boolean;
  auth_time?: number;
}

export type IdJagVerification =
  | { kind: "verified"; claims: IdJagClaims; verified: boolean }
  | { kind: "login_required"; message: string; maxAge: number };

function audienceMatches(aud: JWTPayload["aud"]): boolean {
  const allowed = new Set([agentBaseUrl(), resourceAudience()]);
  const values = Array.isArray(aud) ? aud : aud ? [aud] : [];
  return values.some((value) => allowed.has(value));
}

/**
 * Shared-secret trust is opt-in only. Falling back to SESSION_SECRET would let anything signed with
 * our own session secret double as an upstream identity assertion.
 */
function hs256Secret(): Uint8Array | null {
  const configured = process.env.AGENT_ID_JAG_HS256_SECRET;
  return configured ? new TextEncoder().encode(configured) : null;
}

function trustedIssuers(): string[] {
  return (process.env.AGENT_ID_JAG_ISSUERS ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
}

/**
 * Verify an upstream ID-JAG.
 *
 * Trust configuration comes from the environment: `AGENT_ID_JAG_JWKS_URL` for asymmetric providers
 * (RS256/ES256) or `AGENT_ID_JAG_HS256_SECRET` for shared-secret test providers. Without either,
 * assertions are refused unless `AGENT_ID_JAG_ALLOW_UNVERIFIED=true` (local development only) is set,
 * in which case claim checks still run but the signature is not verified.
 */
export async function verifyIdJag(assertion: string, _ip?: string | null): Promise<IdJagVerification> {
  const header = (() => {
    try {
      return decodeProtectedHeader(assertion);
    } catch {
      throw new AgentAuthError("invalid_token", "The identity assertion is not a valid JWT.", 401);
    }
  })();

  const jwksUrl = process.env.AGENT_ID_JAG_JWKS_URL;
  const allowUnverified = process.env.AGENT_ID_JAG_ALLOW_UNVERIFIED === "true";
  const hsSecret = hs256Secret();
  let payload: JWTPayload;

  if (jwksUrl) {
    try {
      const jwks = createRemoteJWKSet(new URL(jwksUrl));
      const result = await jwtVerify(assertion, jwks, { clockTolerance: 30 });
      payload = result.payload;
    } catch {
      throw new AgentAuthError("invalid_token", "The identity assertion could not be verified.", 401);
    }
  } else if (hsSecret && header.alg === "HS256") {
    try {
      const result = await jwtVerify(assertion, hsSecret, { clockTolerance: 30 });
      payload = result.payload;
    } catch (error) {
      // Log the reason only: the assertion itself is a credential.
      console.warn("[agent-auth] ID-JAG verification failed:", error instanceof Error ? error.message : "unknown");
      throw new AgentAuthError("invalid_token", "The identity assertion could not be verified.", 401);
    }
  } else if (allowUnverified) {
    try {
      payload = decodeJwt(assertion);
    } catch {
      throw new AgentAuthError("invalid_token", "The identity assertion is not a valid JWT.", 401);
    }
  } else {
    throw new AgentAuthError(
      "invalid_token",
      "This server has no trust configuration for the assertion's signing key.",
      401,
    );
  }

  if (!audienceMatches(payload.aud)) {
    throw new AgentAuthError("invalid_token", "The identity assertion audience does not match this service.", 401);
  }
  if (typeof payload.exp !== "number" || payload.exp * 1000 <= Date.now()) {
    throw new AgentAuthError("invalid_token", "The identity assertion has expired.", 401);
  }
  if (typeof payload.iss !== "string" || !payload.iss) {
    throw new AgentAuthError("invalid_token", "The identity assertion is missing its issuer.", 401);
  }
  const issuers = trustedIssuers();
  if (issuers.length > 0 && !issuers.includes(payload.iss)) {
    throw new AgentAuthError("invalid_token", "The identity assertion issuer is not trusted by this service.", 401);
  }
  if (typeof payload.sub !== "string" || !payload.sub) {
    throw new AgentAuthError("invalid_token", "The identity assertion is missing its subject.", 401);
  }
  const claims = payload as IdJagClaims;
  if (claims.email_verified !== true && claims.phone_number_verified !== true) {
    throw new AgentAuthError(
      "invalid_token",
      "The identity assertion must assert a verified email or phone number.",
      401,
    );
  }

  const maxAge = ID_JAG_MAX_AUTH_AGE_SECONDS;
  const authTime = typeof claims.auth_time === "number" ? claims.auth_time : null;
  if (authTime === null) {
    return {
      kind: "login_required",
      message: "The identity assertion is missing auth_time. Re-authenticate at the provider and mint a fresh assertion.",
      maxAge,
    };
  }
  const ageSeconds = Math.floor(Date.now() / 1000) - authTime;
  if (ageSeconds > maxAge) {
    return {
      kind: "login_required",
      message: `auth_time is ${ageSeconds}s old; max allowed is ${maxAge}s. Re-authenticate at the provider and request a fresh ID-JAG.`,
      maxAge,
    };
  }

  return { kind: "verified", claims, verified: !allowUnverified || Boolean(jwksUrl) || header.alg === "HS256" };
}
