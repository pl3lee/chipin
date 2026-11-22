import type { ErrorCode } from "@chipin/contracts";
import { AppError } from "../errors";

/**
 * Error codes used by the auth.md surface. `claim_expired` and the RFC 6749 codes are not in
 * the shared `ERROR_CODES` union yet, so they are widened here rather than in contracts.
 */
export type AgentAuthErrorCode =
  | ErrorCode
  | "claim_expired"
  | "invalid_request"
  | "invalid_client"
  | "unsupported_grant_type"
  | "access_denied";

export class AgentAuthError extends AppError {
  constructor(
    readonly agentCode: AgentAuthErrorCode,
    message: string,
    status = 400,
    extra: Record<string, unknown> = {},
  ) {
    super(agentCode as ErrorCode, message, status, extra);
    this.name = "AgentAuthError";
  }
}

export const claimExpired = (message = "This claim window has closed. Register the agent again.") =>
  new AgentAuthError("claim_expired", message, 410);

export const invalidGrant = (message: string) => new AgentAuthError("invalid_grant", message, 400);

export const invalidToken = (message = "This token is not valid") => new AgentAuthError("invalid_token", message, 401);

export const authorizationPending = (message = "The user has not approved this agent yet.") =>
  new AgentAuthError("authorization_pending", message, 400);

export const slowDown = (interval = 5) =>
  new AgentAuthError("slow_down", "Polling too quickly. Wait for the advertised interval.", 400, { interval });

export const expiredToken = (message = "The user code expired. Start a new claim attempt.") =>
  new AgentAuthError("expired_token", message, 400);

export const interactionRequired = (message: string, extra: Record<string, unknown> = {}) =>
  new AgentAuthError("interaction_required", message, 401, extra);

export const loginRequired = (message: string, maxAge: number) =>
  new AgentAuthError("login_required", message, 401, { max_age: maxAge });

export const forbiddenClaim = (message = "You cannot complete this claim.") =>
  new AgentAuthError("forbidden", message, 403);

export const unsupportedGrant = (grantType: string) =>
  new AgentAuthError("unsupported_grant_type", `Unsupported grant_type: ${grantType || "(missing)"}`, 400);
