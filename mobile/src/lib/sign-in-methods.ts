import { ApiError } from "@/api/api-error"
import type { SignInMethodBody } from "@/generated/api/model"
import { describeError } from "@/lib/errors"

const providerLabels: Record<string, string> = {
  apple: "Apple",
  google: "Google",
}

export const providerLabel = (provider: string): string =>
  providerLabels[provider] ?? provider

// methodDetail is the line under a provider's name: the address it proved, the
// words that stand in for Apple's relay address, or the fact it is not in use.
export const methodDetail = (method: SignInMethodBody): string => {
  if (!method.connected) {
    return "Not connected"
  }
  if (method.is_private_email) {
    return "Hidden by Apple"
  }
  return method.email ?? ""
}

const resultMessages: Record<string, string> = {
  already_connected: "That provider already signs you in.",
  connect_expired: "That took too long, so nothing changed. Try again.",
  connect_failed: "Connecting failed. Try again.",
  connected: "Connected. You can sign in with it now.",
  identity_in_use:
    "That account already signs in to another ChipIn account, so nothing changed.",
  not_available: "This server does not offer that sign-in.",
}

// connectResultMessage turns the one word a finished connect comes back with
// into the sentence a person reads, or null for a word this app does not know.
export const connectResultMessage = (result: string | null): string | null => {
  if (result === null) {
    return null
  }
  return resultMessages[result] ?? null
}

const refusalMessages: Record<string, string> = {
  already_connected: "That provider already signs you in.",
  identity_in_use:
    "That account already signs in to another ChipIn account, so nothing changed.",
  last_sign_in_method:
    "This is your only way to sign in. Connect another one before disconnecting it.",
  not_available: "This server does not offer that sign-in method.",
  session_required: "Sign in again to change your sign-in methods.",
}

const errorKey = (error: unknown): string | null => {
  if (!(error instanceof ApiError)) {
    return null
  }
  const data: unknown = error.data
  if (typeof data !== "object" || data === null || !("key" in data)) {
    return null
  }
  const key = (data as { key?: unknown }).key
  return typeof key === "string" ? key : null
}

export const signInMethodErrorMessage = (
  error: unknown,
  fallback = "Something went wrong. Try again."
): string => {
  const key = errorKey(error)
  if (key !== null) {
    const message = refusalMessages[key]
    if (message) {
      return message
    }
  }
  return describeError(error, fallback)
}

export type AppleConnectCredential = {
  authorizationCode: string | null
  identityToken: string | null
}

export type AppleConnectRequest = {
  authorization_code: string
  identity_token: string
  nonce: string
}

// appleConnectRequest is what the app sends to the iOS connect route, or null
// when Apple returned a credential without the code or token to verify.
export const appleConnectRequest = (
  credential: AppleConnectCredential,
  rawNonce: string
): AppleConnectRequest | null => {
  if (!credential.identityToken || !credential.authorizationCode) {
    return null
  }
  return {
    authorization_code: credential.authorizationCode,
    identity_token: credential.identityToken,
    nonce: rawNonce,
  }
}

export type ConnectReturnParams = Record<string, string | string[] | undefined>

const singleParam = (value: string | string[] | undefined): string | null => {
  if (typeof value === "string") {
    return value
  }
  if (Array.isArray(value) && value.length === 1 && value[0] !== undefined) {
    return value[0]
  }
  return null
}

// readConnectReturn reads the words the browser came back with. The state it
// carries proves the answer belongs to the connect this app started.
export const readConnectReturn = (
  params: ConnectReturnParams,
  expectedState: string
): string | null => {
  const state = singleParam(params.state)
  if (state !== expectedState) {
    throw new Error(
      "The answer did not match this request. Try connecting again."
    )
  }
  return singleParam(params.connect)
}
