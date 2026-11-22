import { AppError } from "../errors";
import { publicBaseUrl } from "../db";
import { randomToken, sha256 } from "../crypto";
import * as repo from "./repo";

/**
 * Google OAuth 2.0 / OpenID Connect. Hand-rolled against the documented endpoints so the
 * package needs no extra dependency: two fetches, one redirect.
 */

export const GOOGLE_AUTHORIZE_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
export const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";
export const GOOGLE_SCOPE = "openid email profile";
export const OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export function googleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || `${publicBaseUrl()}/api/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function googleNotConfigured(): AppError {
  return new AppError(
    "server_error",
    "Google sign-in is not configured on this server. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, then try again.",
    503,
  );
}

/** Only same-origin, absolute-path destinations are allowed; everything else falls back. */
export function normalizeRedirectTo(value: string | null | undefined): string {
  if (!value) return "/dashboard";
  const trimmed = value.trim();
  if (!trimmed.startsWith("/")) return "/dashboard";
  if (trimmed.startsWith("//") || trimmed.includes("\\") || trimmed.includes("\n") || trimmed.includes("\r")) {
    return "/dashboard";
  }
  return trimmed.slice(0, 500);
}

export function stateExpiresAt(now: Date = new Date()): Date {
  return new Date(now.getTime() + OAUTH_STATE_TTL_MS);
}

export function buildAuthorizeUrl(input: {
  state: string;
  config: GoogleConfig;
  loginHint?: string | null;
}): string {
  const url = new URL(GOOGLE_AUTHORIZE_ENDPOINT);
  url.searchParams.set("client_id", input.config.clientId);
  url.searchParams.set("redirect_uri", input.config.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", GOOGLE_SCOPE);
  url.searchParams.set("state", input.state);
  url.searchParams.set("prompt", "select_account");
  url.searchParams.set("access_type", "online");
  url.searchParams.set("include_granted_scopes", "true");
  if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
  return url.toString();
}

/** Stores the hashed state and returns the raw value that goes to Google. */
export async function createOauthState(input: {
  redirectTo: string;
  provider?: string;
  now?: Date;
}): Promise<{ state: string; redirectTo: string; expiresAt: Date }> {
  const now = input.now ?? new Date();
  const state = randomToken(32);
  const expiresAt = stateExpiresAt(now);
  await repo.insertOauthStateRow({
    stateHash: sha256(state),
    provider: input.provider ?? "google",
    redirectTo: input.redirectTo,
    expiresAt,
  });
  return { state, redirectTo: input.redirectTo, expiresAt };
}

export async function consumeOauthState(input: { state: string; now?: Date }): Promise<{ redirectTo: string }> {
  const now = input.now ?? new Date();
  if (!input.state) throw new AppError("invalid_token", "The Google sign-in state is missing.", 400);
  const row = await repo.consumeOauthStateRow(sha256(input.state), now);
  if (!row) {
    throw new AppError("invalid_token", "This sign-in link expired or was already used. Start again.", 400);
  }
  return { redirectTo: normalizeRedirectTo(row.redirectTo) };
}

export interface GoogleTokens {
  accessToken: string;
  idToken: string | null;
}

export async function exchangeCode(input: {
  code: string;
  config: GoogleConfig;
  fetchImpl?: typeof fetch;
}): Promise<GoogleTokens> {
  const doFetch = input.fetchImpl ?? fetch;
  const body = new URLSearchParams({
    code: input.code,
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    redirect_uri: input.config.redirectUri,
    grant_type: "authorization_code",
  });
  let response: Response;
  try {
    response = await doFetch(GOOGLE_TOKEN_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
      body,
    });
  } catch {
    throw new AppError("server_error", "Could not reach Google to finish sign-in. Try again.", 502);
  }
  if (!response.ok) {
    throw new AppError("invalid_grant", "Google rejected the sign-in code. Start again.", 400);
  }
  const payload = (await response.json().catch(() => null)) as
    | { access_token?: string; id_token?: string; error?: string }
    | null;
  if (!payload?.access_token) {
    throw new AppError("invalid_grant", "Google did not return an access token.", 400);
  }
  return { accessToken: payload.access_token, idToken: payload.id_token ?? null };
}

export interface GoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture: string | null;
}

export function parseUserInfo(payload: unknown): GoogleProfile {
  const data = (payload ?? {}) as Record<string, unknown>;
  const sub = typeof data.sub === "string" ? data.sub : null;
  const email = typeof data.email === "string" ? data.email.trim().toLowerCase() : null;
  if (!sub || !email) {
    throw new AppError("invalid_grant", "Google did not return a usable account.", 400);
  }
  const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : email.split("@")[0] ?? "Friend";
  const picture = typeof data.picture === "string" ? data.picture : null;
  return {
    sub,
    email,
    emailVerified: data.email_verified === true || data.email_verified === "true",
    name,
    picture,
  };
}

export async function fetchUserInfo(input: { accessToken: string; fetchImpl?: typeof fetch }): Promise<GoogleProfile> {
  const doFetch = input.fetchImpl ?? fetch;
  let response: Response;
  try {
    response = await doFetch(GOOGLE_USERINFO_ENDPOINT, {
      headers: { authorization: `Bearer ${input.accessToken}`, accept: "application/json" },
    });
  } catch {
    throw new AppError("server_error", "Could not read your Google profile. Try again.", 502);
  }
  if (!response.ok) {
    throw new AppError("invalid_grant", "Google would not share your profile. Start again.", 400);
  }
  return parseUserInfo(await response.json().catch(() => null));
}
