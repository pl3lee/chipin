import { AppError, badRequest } from "../errors";

/**
 * Auth mode switch. The product keeps the full email/password + Google stack; a demo or
 * testing deployment can instead run username-only sign-in with no passwords at all.
 *
 * AUTH_MODE=password → full auth (set this for anything real; see docs/DEPLOY.md).
 * AUTH_MODE unset or anything else → "simple" (username only). Fail-open to simple is a
 * deliberate choice for the demo deployment, hence the loud warning in the docs.
 */

export type AuthMode = "simple" | "password";

export const SIMPLE_MODE_MESSAGE = "Password auth is disabled in simple mode. Use POST /api/auth/simple.";
export const PASSWORD_MODE_MESSAGE =
  "Simple auth is disabled in password mode. Sign in with your email and password.";

/** Read on every call (not cached) so tests and a rolling restart can flip the mode. */
export function authMode(): AuthMode {
  return process.env.AUTH_MODE?.trim().toLowerCase() === "password" ? "password" : "simple";
}

export function isSimpleMode(): boolean {
  return authMode() === "simple";
}

export function isPasswordMode(): boolean {
  return authMode() === "password";
}

/** 400 bad_request — the shape the UI already knows how to render. */
export function assertPasswordAuthEnabled(): void {
  if (authMode() !== "password") throw badRequest(SIMPLE_MODE_MESSAGE);
}

/** The simple endpoint does not exist at all in password mode. */
export function assertSimpleAuthEnabled(): void {
  if (authMode() !== "simple") {
    throw new AppError(
      "not_found",
      "POST /api/auth/simple is only available when AUTH_MODE=simple.",
      404,
    );
  }
}
