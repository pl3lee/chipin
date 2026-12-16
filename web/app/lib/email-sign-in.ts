export type EmailSignInErrorKey =
  | "invalid_email"
  | "invalid_code"
  | "code_expired"
  | "too_many_attempts"
  | "email_unavailable"
  | "signup_closed"
  | "identity_in_use"

const messages: Record<EmailSignInErrorKey, string> = {
  invalid_email: "Enter a valid email address.",
  invalid_code: "That code is not right. Check the email and try again.",
  code_expired: "That code has expired. Send a new code.",
  too_many_attempts: "Too many codes. Wait a few minutes and try again.",
  email_unavailable: "We could not send the email. Try again in a moment.",
  signup_closed:
    "This server is invite-only. You need an invite to create an account.",
  identity_in_use: "That email already signs in to another ChipIn account.",
}

export const emailSignInMessage = (key: string | null): string =>
  key && key in messages
    ? messages[key as EmailSignInErrorKey]
    : "Sign-in failed. Try again."

export const cleanSignInCode = (value: string) =>
  value.replace(/\D/g, "").slice(0, 6)

export const isNewEmailStartResult = <T extends object>(
  result: T | undefined,
  handled: T | undefined
) => Boolean(result && result !== handled)
