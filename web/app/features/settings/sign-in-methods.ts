import type { SignInMethodBody } from "~/generated/api/model"
import { isErrorModel } from "~/lib/api-response"
import { ApiError } from "~/lib/orval-fetch"

export type SignInMethod = SignInMethodBody

export const CONNECT_CODE_PARAM = "connect_code"
export const CONNECT_RESULT_PARAM = "connect"
export const CONNECTED_MESSAGE = "Connected. You can sign in with it now."

const providerLabels: Record<string, string> = {
  apple: "Apple",
  google: "Google",
}

export const providerLabel = (provider: string): string =>
  providerLabels[provider] ?? provider

export const methodAddress = (method: SignInMethod): string => {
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
  session_required:
    "Sign in again in this browser to change your sign-in methods.",
}

export const connectFailureMessage = (result: string | null): string | null =>
  result === null ? null : (refusalMessages[result] ?? null)

export const signInMethodErrorMessage = (error: unknown): string => {
  if (error instanceof ApiError && isErrorModel(error.data)) {
    const message = refusalMessages[error.data.key]
    if (message) {
      return message
    }
  }

  return error instanceof Error && error.message.length > 0
    ? error.message
    : "Something went wrong. Please try again."
}

export const isSignInMethodsUnavailable = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 403 &&
  isErrorModel(error.data) &&
  error.data.key === "not_available"
