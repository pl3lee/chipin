import { SignJWT, jwtVerify, decodeProtectedHeader, type JWTPayload } from "jose";
import type { AgentRegistration } from "@chipin/db";
import {
  IDENTITY_ASSERTION_TTL_SECONDS,
  agentBaseUrl,
  resourceAudience,
  sessionKey,
} from "./config";
import { invalidGrant } from "./errors";
import { randomToken } from "../crypto";

export interface IdentityAssertionClaims extends JWTPayload {
  registration_type: AgentRegistration["type"];
  scopes: string[];
  email?: string;
  email_verified?: boolean;
  auth_time?: number;
}

export interface SignedIdentityAssertion {
  assertion: string;
  jti: string;
  expiresAt: Date;
  scopes: string[];
}

/**
 * Mint a service-signed identity assertion (HS256, 24h). The bearer of the registration id; the
 * `jti` is persisted on the registration so minting a new assertion supersedes the previous one.
 */
export async function signIdentityAssertion(
  registration: Pick<AgentRegistration, "id" | "type" | "status" | "email">,
  options: { scopes: string[]; emailVerified?: boolean; authTime?: number; jti?: string },
): Promise<SignedIdentityAssertion> {
  const jti = options.jti ?? randomToken(16);
  const now = Math.floor(Date.now() / 1000);
  const exp = now + IDENTITY_ASSERTION_TTL_SECONDS;
  const claims: IdentityAssertionClaims = {
    registration_type: registration.type,
    scopes: options.scopes,
    ...(registration.email ? { email: registration.email } : {}),
    ...(options.emailVerified ? { email_verified: true } : {}),
    ...(options.authTime ? { auth_time: options.authTime } : {}),
  };
  const assertion = await new SignJWT(claims)
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(agentBaseUrl())
    .setAudience(resourceAudience())
    .setSubject(registration.id)
    .setJti(jti)
    .setIssuedAt(now)
    .setExpirationTime(exp)
    .sign(sessionKey());
  return { assertion, jti, expiresAt: new Date(exp * 1000), scopes: options.scopes };
}

export interface VerifiedIdentityAssertion {
  registrationId: string;
  jti: string;
  claims: IdentityAssertionClaims;
}

/** Verify a service-signed assertion for the jwt-bearer grant. */
export async function verifyIdentityAssertion(assertion: string): Promise<VerifiedIdentityAssertion> {
  let payload: JWTPayload;
  try {
    const header = decodeProtectedHeader(assertion);
    if (header.alg !== "HS256") throw new Error("unexpected signing algorithm");
    const result = await jwtVerify(assertion, sessionKey(), {
      issuer: agentBaseUrl(),
      audience: resourceAudience(),
      algorithms: ["HS256"],
      clockTolerance: 5,
    });
    payload = result.payload;
  } catch {
    throw invalidGrant("The identity assertion is invalid or expired. Register the agent again.");
  }
  const registrationId = payload.sub;
  const jti = payload.jti;
  if (!registrationId || !jti) throw invalidGrant("The identity assertion is missing required claims.");
  const claims = payload as IdentityAssertionClaims;
  if (!Array.isArray(claims.scopes)) throw invalidGrant("The identity assertion is missing its scopes.");
  return { registrationId, jti, claims };
}
