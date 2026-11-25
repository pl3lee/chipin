import { AppError, badRequest } from "../errors";

/**
 * Auth mode switch.
 *
 * AUTH_MODE=google    → Google sign-in only. No password form, no username box.
 * AUTH_MODE=password  → email + password + Google (the full stack).
 * AUTH_MODE=simple    → username-only find-or-create, plus Google (demo/testing).
 *
 * Unset or unknown falls back to "simple" so a throwaway local checkout stays usable; the live
 * deployment sets google explicitly. Read on every call (not cached) so tests and a rolling
 * restart can flip the mode.
 */

export type AuthMode = "google" | "simple" | "password";

export const SIMPLE_MODE_MESSAGE = "Password auth is disabled in simple mode. Use POST /api/auth/simple.";
export const PASSWORD_MODE_MESSAGE =
  "Simple auth is disabled in password mode. Sign in with your email and password.";
export const GOOGLE_ONLY_MESSAGE = "Password and username sign-in are turned off. Sign in with Google.";

export function authMode(): AuthMode {
  const raw = process.env.AUTH_MODE?.trim().toLowerCase();
  if (raw === "password") return "password";
  if (raw === "google") return "google";
  return "simple";
}

export function isGoogleOnly(): boolean {
  return authMode() === "google";
}

export function isSimpleMode(): boolean {
  return authMode() === "simple";
}

export function isPasswordMode(): boolean {
  return authMode() === "password";
}

/** 400 bad_request — the shape the UI already knows how to render. */
export function assertPasswordAuthEnabled(): void {
  const mode = authMode();
  if (mode !== "password") throw badRequest(mode === "google" ? GOOGLE_ONLY_MESSAGE : SIMPLE_MODE_MESSAGE);
}

/** The simple endpoint exists only in simple mode. */
export function assertSimpleAuthEnabled(): void {
  const mode = authMode();
  if (mode !== "simple") {
    throw new AppError(
      "not_found",
      mode === "google"
        ? "Username sign-in is turned off. Use Google sign-in."
        : "POST /api/auth/simple is only available when AUTH_MODE=simple.",
      404,
    );
  }
}
