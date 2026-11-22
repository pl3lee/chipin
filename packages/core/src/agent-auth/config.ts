import { publicBaseUrl } from "../db";

/** Scopes an agent token can hold. */
export const AGENT_SCOPE = {
  read: "chipin.read",
  write: "chipin.write",
  profile: "chipin.profile",
} as const;

export type AgentScope = (typeof AGENT_SCOPE)[keyof typeof AGENT_SCOPE];

/** Anonymous registrations can read immediately; claiming upgrades to write access. */
export const PRE_CLAIM_SCOPES: string[] = [AGENT_SCOPE.read];
export const POST_CLAIM_SCOPES: string[] = [AGENT_SCOPE.read, AGENT_SCOPE.write, AGENT_SCOPE.profile];

export const ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
export const USER_CODE_TTL_MS = 10 * 60 * 1000;
export const CLAIM_TTL_MS = 24 * 60 * 60 * 1000;
export const CLAIM_INTERVAL_SECONDS = 5;
export const IDENTITY_ASSERTION_TTL_SECONDS = 24 * 60 * 60;
export const ID_JAG_MAX_AUTH_AGE_SECONDS = Number(process.env.AGENT_ID_JAG_MAX_AUTH_AGE_SECONDS ?? 3600);

export const CLAIM_GRANT = "urn:workos:agent-auth:grant-type:claim";
export const JWT_BEARER_GRANT = "urn:ietf:params:oauth:grant-type:jwt-bearer";
export const ID_JAG_ASSERTION_TYPE = "urn:ietf:params:oauth:token-type:id-jag";

export function agentBaseUrl(): string {
  return publicBaseUrl();
}

/** The canonical resource identifier agents should use as `aud` (matches PRM `resource`). */
export function resourceAudience(): string {
  return `${agentBaseUrl()}/`;
}

export function claimUrl(): string {
  return `${agentBaseUrl()}/agent/identity/claim`;
}

export function tokenUrl(): string {
  return `${agentBaseUrl()}/oauth2/token`;
}

export function revocationUrl(): string {
  return `${agentBaseUrl()}/oauth2/revoke`;
}

export function protectedResourceMetadataUrl(): string {
  return `${agentBaseUrl()}/.well-known/oauth-protected-resource`;
}

/** Where a human confirms the user code (web app claim page). */
export function claimPageUrl(attemptToken: string): string {
  return `${agentBaseUrl()}/agent/claim?claim_attempt_token=${encodeURIComponent(attemptToken)}`;
}

export function sessionSecret(): string {
  return process.env.SESSION_SECRET ?? "dev-only-change-me-please-32-chars-min";
}

export function sessionKey(): Uint8Array {
  return new TextEncoder().encode(sessionSecret());
}
