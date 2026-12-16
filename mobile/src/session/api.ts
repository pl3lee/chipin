// React Native keeps cookies, and a local-bypass server sets a session cookie
// on any anonymous request.

import { parseTelemetry, type Telemetry } from "@chipin/core/telemetry"
import type { SignupMode } from "@/lib/server-check"

import type { AppleSignInRequest } from "./apple"
import { readAppleSession } from "./apple"

export type DiscoveryMode = "google" | "local-bypass"

export type { SignupMode }

export const SIGNUP_CLOSED_MESSAGE =
  "This server is invite-only. Ask someone who uses it to add you by your email, or to send you an invite link."

export type Discovery = {
  telemetry: Telemetry | null
  authProviders: string[]
  service: "chipin"
  signIn: DiscoveryMode
  signup: SignupMode
}

export type DiscoveryErrorKind = "network" | "not-chipin"

export class DiscoveryError extends Error {
  readonly kind: DiscoveryErrorKind

  constructor(kind: DiscoveryErrorKind, message: string) {
    super(message)
    this.name = "DiscoveryError"
    this.kind = kind
  }
}

const NETWORK_MESSAGE =
  "Can't reach that server. Check the address and that the server is running."

const NOT_CHIPIN_MESSAGE =
  "This is not a ChipIn server, or it runs an older version."

const REQUEST_TIMEOUT_MS = 12_000

type FetchWithTimeoutResult =
  | { ok: true; response: Response }
  | { ok: false; error: DiscoveryError }

const fetchWithTimeout = async (
  url: string,
  init?: RequestInit
): Promise<FetchWithTimeoutResult> => {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)

  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    return { ok: true, response }
  } catch {
    return {
      ok: false,
      error: new DiscoveryError("network", NETWORK_MESSAGE),
    }
  } finally {
    clearTimeout(timer)
  }
}

const readAuthProviders = (value: unknown): string[] => {
  if (!Array.isArray(value)) {
    return []
  }

  return value.filter(
    (entry): entry is string => typeof entry === "string" && entry !== ""
  )
}

const parseDiscovery = (data: unknown): Discovery | null => {
  if (typeof data !== "object" || data === null) {
    return null
  }

  const record = data as {
    telemetry?: unknown
    authProviders?: unknown
    service?: unknown
    signIn?: unknown
    signup?: unknown
  }
  if (
    record.service !== "chipin" ||
    (record.signIn !== "google" && record.signIn !== "local-bypass")
  ) {
    return null
  }

  return {
    telemetry: parseTelemetry(record.telemetry),
    authProviders: readAuthProviders(record.authProviders),
    service: "chipin",
    signIn: record.signIn,
    signup: record.signup === "invited" ? "invited" : "open",
  }
}

export const discoverServer = async (origin: string): Promise<Discovery> => {
  const result = await fetchWithTimeout(`${origin}/auth/mobile/discovery`, {
    headers: { Accept: "application/json" },
  })

  if (!result.ok) {
    throw result.error
  }

  if (result.response.status !== 200) {
    throw new DiscoveryError("not-chipin", NOT_CHIPIN_MESSAGE)
  }

  let data: unknown
  try {
    data = await result.response.json()
  } catch {
    throw new DiscoveryError("not-chipin", NOT_CHIPIN_MESSAGE)
  }

  const discovery = parseDiscovery(data)
  if (!discovery) {
    throw new DiscoveryError("not-chipin", NOT_CHIPIN_MESSAGE)
  }

  return discovery
}

type TokenResponse = { sessionToken?: unknown }

export const exchangeCodeForToken = async (
  origin: string,
  code: string,
  codeVerifier: string
): Promise<string> => {
  const result = await fetchWithTimeout(`${origin}/auth/mobile/token`, {
    body: JSON.stringify({ code, code_verifier: codeVerifier }),
    credentials: "omit",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    method: "POST",
  })

  if (!result.ok) {
    throw result.error
  }

  if (result.response.status === 400) {
    throw new Error("That sign-in link has expired. Try again.")
  }

  if (!result.response.ok) {
    throw new Error("Sign-in failed. Try again.")
  }

  let data: TokenResponse
  try {
    data = (await result.response.json()) as TokenResponse
  } catch {
    throw new Error("That server did not return a session. Try again.")
  }

  if (typeof data.sessionToken !== "string" || data.sessionToken === "") {
    throw new Error("That server did not return a session. Try again.")
  }

  return data.sessionToken
}

// requestAppleSession hands the server what the native sheet returned, which
// verifies the identity token and answers with the same kind of session the
// Google handoff produces.
export const requestAppleSession = async (
  origin: string,
  request: AppleSignInRequest
): Promise<string> => {
  const result = await fetchWithTimeout(`${origin}/v1/auth/apple/mobile`, {
    body: JSON.stringify(request),
    credentials: "omit",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    method: "POST",
  })

  if (!result.ok) {
    throw result.error
  }

  const outcome = await readAppleSession(result.response)
  switch (outcome.outcome) {
    case "session":
      return outcome.token
    case "signup-closed":
      throw new Error(SIGNUP_CLOSED_MESSAGE)
    case "failed":
      throw new Error("Apple sign-in failed. Try again.")
  }
}

type ReviewSessionResponse = { session_token?: unknown }

export const WRONG_REVIEW_CREDENTIALS_MESSAGE = "Wrong email or password."
export const REVIEW_RATE_LIMITED_MESSAGE =
  "Too many attempts. Try again in 15 minutes."

// requestReviewSession signs in the one App Review account a server lists in
// auth_providers.
export const requestReviewSession = async (
  origin: string,
  email: string,
  password: string
): Promise<string> => {
  const result = await fetchWithTimeout(`${origin}/v1/auth/review/session`, {
    body: JSON.stringify({ email, password }),
    credentials: "omit",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    method: "POST",
  })

  if (!result.ok) {
    throw result.error
  }

  if (result.response.status === 401) {
    throw new Error(WRONG_REVIEW_CREDENTIALS_MESSAGE)
  }
  if (result.response.status === 429) {
    throw new Error(REVIEW_RATE_LIMITED_MESSAGE)
  }
  if (!result.response.ok) {
    throw new Error("Sign-in failed. Try again.")
  }

  let data: ReviewSessionResponse
  try {
    data = (await result.response.json()) as ReviewSessionResponse
  } catch {
    throw new Error("That server did not return a session. Try again.")
  }

  if (typeof data.session_token !== "string" || data.session_token === "") {
    throw new Error("That server did not return a session. Try again.")
  }

  return data.session_token
}

export const requestEmailCode = async (
  origin: string,
  email: string
): Promise<void> => {
  const result = await fetchWithTimeout(`${origin}/v1/auth/email/start`, {
    body: JSON.stringify({ email }),
    credentials: "omit",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    method: "POST",
  })
  if (!result.ok) throw result.error
  if (result.response.status === 204) return
  throw new Error(emailErrorMessage(await readEmailError(result.response)))
}

export const requestEmailSession = async (
  origin: string,
  email: string,
  code: string,
  invite: string | null
): Promise<string> => {
  const result = await fetchWithTimeout(`${origin}/v1/auth/email/verify`, {
    body: JSON.stringify({ email, code, ...(invite ? { invite } : {}) }),
    credentials: "omit",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    method: "POST",
  })
  if (!result.ok) throw result.error
  if (!result.response.ok)
    throw new Error(emailErrorMessage(await readEmailError(result.response)))
  const data: { session_token?: unknown } = await result.response.json()
  if (typeof data.session_token !== "string" || data.session_token === "")
    throw new Error("Sign-in failed. Try again.")
  return data.session_token
}

const readEmailError = async (response: Response): Promise<string> => {
  try {
    const data: { key?: unknown } = await response.json()
    return typeof data.key === "string" ? data.key : ""
  } catch {
    return ""
  }
}

export type EmailErrorKey =
  | "invalid_email"
  | "invalid_code"
  | "code_expired"
  | "too_many_attempts"
  | "email_unavailable"
  | "signup_closed"
const emailErrorMessages: Record<EmailErrorKey, string> = {
  invalid_email: "Enter a valid email address.",
  invalid_code: "That code is not right. Check the email and try again.",
  code_expired: "That code has expired. Send a new code.",
  too_many_attempts: "Too many codes. Wait a few minutes and try again.",
  email_unavailable: "We could not send the email. Try again in a moment.",
  signup_closed:
    "This server is invite-only. You need an invite to create an account.",
}
export const emailErrorMessage = (key: string): string => {
  return Object.hasOwn(emailErrorMessages, key)
    ? emailErrorMessages[key as EmailErrorKey]
    : "Sign-in failed. Try again."
}
export const emailCodeDigits = (value: string): string =>
  value.replace(/\D/g, "").slice(0, 6)

const extractBearerToken = (value: string | null): string | null => {
  if (!value?.startsWith("Bearer ")) {
    return null
  }

  const token = value.slice("Bearer ".length).trim()
  return token === "" ? null : token
}

// Local development servers authenticate anonymous requests as the stand-in
// dev person and return the session in the response header.
export const fetchLocalBypassToken = async (
  origin: string
): Promise<string> => {
  const result = await fetchWithTimeout(`${origin}/v1/me`, {
    // No cookie: the token arrives in the Authorization response header, which
    // the server only sends to a request it did not already know.
    credentials: "omit",
    // On iOS a replayed response carries no Authorization header.
    cache: "no-store",
    headers: { Accept: "application/json", "Cache-Control": "no-cache" },
  })

  if (!result.ok) {
    throw result.error
  }

  if (!result.response.ok) {
    throw new Error(
      "That server did not sign you in for local development. Turn on LOCAL_AUTH_BYPASS and try again."
    )
  }

  const token = extractBearerToken(result.response.headers.get("Authorization"))
  if (!token) {
    throw new Error("That server did not issue a session. Try again.")
  }

  return token
}

export const requestLogout = async (
  origin: string,
  token: string
): Promise<void> => {
  await fetchWithTimeout(`${origin}/v1/auth/logout`, {
    credentials: "omit",
    headers: { Authorization: `Bearer ${token}` },
    method: "POST",
  })
}
