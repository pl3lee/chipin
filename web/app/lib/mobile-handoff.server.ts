import { env } from "~/lib/env.server"

const HANDOFF_CODE_TTL_MS = 120_000
const AES_GCM_IV_BYTES = 12
const HKDF_INFO = "chipin-mobile-handoff"
const APP_REDIRECT_PROTOCOL = "chipin:"
const EXPO_GO_REDIRECT_PROTOCOLS = new Set(["exp:", "exps:"])
const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/
const CODE_VERIFIER_MIN_LENGTH = 43
const CODE_VERIFIER_MAX_LENGTH = 128
const APP_STATE_MAX_LENGTH = 256

export type MobileHandoff = {
  appState: string
  codeChallenge: string
  redirectUri: string
}

export type MobileAuthProvider = "google" | "apple"

export type HandoffCheck<T> =
  | { ok: true; value: T }
  | { ok: false; reason: string }

type SealedHandoff = {
  codeChallenge: string
  expiresAt: number
  sessionToken: string
}

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const validateRedirectUri = (
  value: string | null
): HandoffCheck<string> => {
  if (!value) {
    return { ok: false, reason: "redirect_uri is required" }
  }

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    return { ok: false, reason: "redirect_uri must be an absolute URI" }
  }

  if (parsed.protocol === APP_REDIRECT_PROTOCOL) {
    return { ok: true, value }
  }

  if (
    EXPO_GO_REDIRECT_PROTOCOLS.has(parsed.protocol) &&
    env.mobileExpoGoRedirects
  ) {
    return { ok: true, value }
  }

  return {
    ok: false,
    reason: "redirect_uri must use the chipin: scheme",
  }
}

// App builds from before the Apple button send no provider at all and mean
// Google; anything other than the two providers the server can start is a
// request this route refuses.
export const validateAuthProvider = (
  value: string | null
): HandoffCheck<MobileAuthProvider> => {
  if (value === null) {
    return { ok: true, value: "google" }
  }
  if (value === "google" || value === "apple") {
    return { ok: true, value }
  }

  return { ok: false, reason: "provider must be google or apple" }
}

export const validateAppState = (
  value: string | null
): HandoffCheck<string> => {
  if (!value) {
    return { ok: false, reason: "state is required" }
  }

  if (value.length > APP_STATE_MAX_LENGTH) {
    return { ok: false, reason: "state must be at most 256 characters" }
  }

  return { ok: true, value }
}

export const validateCodeChallenge = (
  challenge: string | null,
  method: string | null
): HandoffCheck<string> => {
  if (method !== "S256") {
    return { ok: false, reason: "code_challenge_method must be S256" }
  }

  if (!challenge || !CODE_CHALLENGE_PATTERN.test(challenge)) {
    return {
      ok: false,
      reason: "code_challenge must be 43 base64url characters",
    }
  }

  return { ok: true, value: challenge }
}

export const parseStoredMobileHandoff = (
  value: unknown
): MobileHandoff | null => {
  if (typeof value !== "object" || value === null) {
    return null
  }

  const { appState, codeChallenge, redirectUri } = value as {
    appState?: unknown
    codeChallenge?: unknown
    redirectUri?: unknown
  }
  if (
    typeof appState !== "string" ||
    typeof codeChallenge !== "string" ||
    typeof redirectUri !== "string"
  ) {
    return null
  }

  const uri = validateRedirectUri(redirectUri)
  const state = validateAppState(appState)
  const challenge = validateCodeChallenge(codeChallenge, "S256")

  if (!uri.ok || !state.ok || !challenge.ok) {
    return null
  }

  return {
    appState: state.value,
    codeChallenge: challenge.value,
    redirectUri: uri.value,
  }
}

const deriveHandoffKey = async () => {
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(env.sessionCookieSecret),
    "HKDF",
    false,
    ["deriveKey"]
  )

  return crypto.subtle.deriveKey(
    {
      hash: "SHA-256",
      info: encoder.encode(HKDF_INFO),
      name: "HKDF",
      salt: new Uint8Array(0),
    },
    keyMaterial,
    { length: 256, name: "AES-GCM" },
    false,
    ["decrypt", "encrypt"]
  )
}

const codeChallengeFor = async (codeVerifier: string) => {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    encoder.encode(codeVerifier)
  )

  return Buffer.from(digest).toString("base64url")
}

const isCodeVerifier = (value: string) =>
  value.length >= CODE_VERIFIER_MIN_LENGTH &&
  value.length <= CODE_VERIFIER_MAX_LENGTH

export const sealHandoffCode = async (input: {
  codeChallenge: string
  sessionToken: string
}): Promise<string> => {
  const key = await deriveHandoffKey()
  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES))
  const payload: SealedHandoff = {
    codeChallenge: input.codeChallenge,
    expiresAt: Date.now() + HANDOFF_CODE_TTL_MS,
    sessionToken: input.sessionToken,
  }
  const ciphertext = await crypto.subtle.encrypt(
    { iv, name: "AES-GCM" },
    key,
    encoder.encode(JSON.stringify(payload))
  )
  const sealed = new Uint8Array(AES_GCM_IV_BYTES + ciphertext.byteLength)
  sealed.set(iv)
  sealed.set(new Uint8Array(ciphertext), AES_GCM_IV_BYTES)

  return Buffer.from(sealed).toString("base64url")
}

const unsealHandoffCode = async (
  code: string
): Promise<SealedHandoff | null> => {
  const sealed = Buffer.from(code, "base64url")
  if (sealed.length <= AES_GCM_IV_BYTES) {
    return null
  }

  let payload: unknown
  try {
    const key = await deriveHandoffKey()
    const plaintext = await crypto.subtle.decrypt(
      { iv: sealed.subarray(0, AES_GCM_IV_BYTES), name: "AES-GCM" },
      key,
      sealed.subarray(AES_GCM_IV_BYTES)
    )
    payload = JSON.parse(decoder.decode(plaintext))
  } catch {
    return null
  }

  if (typeof payload !== "object" || payload === null) {
    return null
  }

  const { codeChallenge, expiresAt, sessionToken } = payload as {
    codeChallenge?: unknown
    expiresAt?: unknown
    sessionToken?: unknown
  }
  if (
    typeof codeChallenge !== "string" ||
    typeof expiresAt !== "number" ||
    typeof sessionToken !== "string" ||
    sessionToken.length === 0
  ) {
    return null
  }

  if (Date.now() >= expiresAt) {
    return null
  }

  return { codeChallenge, expiresAt, sessionToken }
}

export const redeemHandoffCode = async (input: {
  code: string
  codeVerifier: string
}): Promise<{ sessionToken: string } | null> => {
  if (!isCodeVerifier(input.codeVerifier)) {
    return null
  }

  const sealed = await unsealHandoffCode(input.code)
  if (!sealed) {
    return null
  }

  const challenge = await codeChallengeFor(input.codeVerifier)
  if (challenge !== sealed.codeChallenge) {
    return null
  }

  return { sessionToken: sealed.sessionToken }
}

export const appendRedirectParams = (
  redirectUri: string,
  params: ReadonlyArray<readonly [string, string]>
): string => {
  const target = new URL(redirectUri)
  for (const [name, value] of params) {
    target.searchParams.set(name, value)
  }

  return target.toString()
}
