import type { SignInMethodBody } from "~/generated/api/model"
import { isErrorModel } from "~/lib/api-response"
import { ApiError } from "~/lib/orval-fetch"

export type SignInMethod = SignInMethodBody

const providerLabels: Record<string, string> = {
  apple: "Apple",
  google: "Google",
}

export const providerLabel = (provider: string): string =>
  providerLabels[provider] ?? provider

// methodAddress is the line under a provider's name: the address it proved, or
// the one sentence Apple's Hide My Email leaves to show.
export const methodAddress = (method: SignInMethod): string => {
  if (!method.connected) {
    return "Not connected"
  }
  if (method.is_private_email) {
    return "Hidden by Apple"
  }
  return method.email ?? ""
}

const resultMessages: Record<string, string> = {
  connected: "Connected. You can sign in with it now.",
  identity_in_use:
    "That account already signs in to another ChipIn account, so nothing changed.",
  already_connected: "That provider already signs you in.",
  connect_expired: "That took too long, so nothing changed. Try again.",
  not_available: "This server does not offer that sign-in.",
  connect_failed: "Connecting failed. Try again.",
}

export type ConnectResultTone = "success" | "error"

// connectResultNotice turns the one word a finished connect leaves in the URL
// into the sentence a person reads, or null for a word this client does not know.
export const connectResultNotice = (
  result: string | null
): { message: string; tone: ConnectResultTone } | null => {
  if (!result) {
    return null
  }

  const message = resultMessages[result]
  if (!message) {
    return null
  }

  return { message, tone: result === "connected" ? "success" : "error" }
}

const refusalMessages: Record<string, string> = {
  last_sign_in_method:
    "This is your only way to sign in. Connect another one before disconnecting it.",
  identity_in_use:
    "That account already signs in to another ChipIn account, so nothing changed.",
  session_required:
    "Sign in again in this browser to change your sign-in methods.",
  not_available: "This server does not offer that sign-in method.",
}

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

// isSignInMethodsUnavailable hides the section from the App Review person, which
// the server refuses for every route of this feature.
export const isSignInMethodsUnavailable = (error: unknown): boolean =>
  error instanceof ApiError &&
  error.status === 403 &&
  isErrorModel(error.data) &&
  error.data.key === "not_available"
