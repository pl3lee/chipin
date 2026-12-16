import type { SignInMethodBody } from "@chipin/core/generated/model"
import { ApiError } from "@/api/api-error"
import { describeError } from "@/lib/errors"

export const CONNECT_CODE_PARAM = "connect_code"
export const CONNECTED_MESSAGE = "Connected. You can sign in with it now."
const providerNames: Record<"google" | "apple" | "email", string> = {
  google: "Google",
  apple: "Apple",
  email: "Email",
}
export const offeredSignInMethodsLabel = (providers: string[]): string => {
  const names = providers
    .filter(
      (provider): provider is keyof typeof providerNames =>
        provider in providerNames
    )
    .map((provider) => providerNames[provider])
  if (names.length < 2) return names[0] ?? ""
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`
}

export const methodDetail = (method: SignInMethodBody): string => {
  if (!method.connected) {
    return "Not connected"
  }
  if (method.is_private_email) {
    return "Hidden by Apple"
  }
  return method.email ?? ""
}

const refusalMessages: Record<string, string> = {
  already_connected: "That provider already signs you in.",
  connect_expired: "That took too long, so nothing changed. Try again.",
  connect_failed: "Connecting failed. Try again.",
  connect_mismatch:
    "That connect belongs to another account, so nothing changed.",
  identity_in_use:
    "That account already signs in to another ChipIn account, so nothing changed.",
  invalid_credentials: "Apple did not accept that sign-in. Try again.",
  last_sign_in_method:
    "This is your only way to sign in. Connect another one before disconnecting it.",
  not_available: "This server does not offer that sign-in.",
  session_required: "Sign in again to change your sign-in methods.",
}

export const connectResultMessage = (result: string | null): string | null => {
  if (result === null) {
    return null
  }
  return refusalMessages[result] ?? null
}

export const errorKey = (error: unknown): string | null => {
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

export type ConnectReturn = {
  code: string | null
  result: string | null
}

const singleParam = (value: string | string[] | undefined): string | null => {
  if (typeof value === "string") {
    return value
  }
  if (Array.isArray(value) && value.length === 1 && value[0] !== undefined) {
    return value[0]
  }
  return null
}

export const readConnectReturn = (
  params: ConnectReturnParams,
  expectedState: string
): ConnectReturn => {
  const state = singleParam(params.state)
  if (state !== expectedState) {
    throw new Error(
      "The answer did not match this request. Try connecting again."
    )
  }

  return {
    code: singleParam(params[CONNECT_CODE_PARAM]),
    result: singleParam(params.connect),
  }
}
