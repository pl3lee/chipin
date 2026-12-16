import { describe, expect, it } from "vitest"

import {
  cleanSignInCode,
  emailSignInMessage,
  isNewEmailStartResult,
} from "./email-sign-in"

describe("email sign-in helpers", () => {
  it.each([
    ["invalid_email", "Enter a valid email address."],
    ["invalid_code", "That code is not right. Check the email and try again."],
    ["code_expired", "That code has expired. Send a new code."],
    ["too_many_attempts", "Too many codes. Wait a few minutes and try again."],
    [
      "email_unavailable",
      "We could not send the email. Try again in a moment.",
    ],
    [
      "signup_closed",
      "This server is invite-only. You need an invite to create an account.",
    ],
    [
      "identity_in_use",
      "That email already signs in to another ChipIn account.",
    ],
  ])("maps %s to its words", (key, message) => {
    expect(emailSignInMessage(key)).toBe(message)
  })

  it("uses the fallback for unknown errors", () => {
    expect(emailSignInMessage("unknown")).toBe("Sign-in failed. Try again.")
    expect(emailSignInMessage(null)).toBe("Sign-in failed. Try again.")
  })

  it("keeps only the first six digits of a pasted code", () => {
    expect(cleanSignInCode("12a3 4567")).toBe("123456")
  })

  it("does not reapply a completed start response after returning to email", () => {
    const completedStart = { intent: "sent", email: "old@example.com" }
    const step = "email"
    const address = "new@example.com"

    expect(isNewEmailStartResult(completedStart, completedStart)).toBe(false)
    expect(step).toBe("email")
    expect(address).toBe("new@example.com")
  })

  it("shows the resend confirmation only for a fresh successful start result", () => {
    const result = { intent: "sent", email: "person@example.com" }

    expect(isNewEmailStartResult(result, undefined)).toBe(true)
    expect(isNewEmailStartResult(result, result)).toBe(false)
  })
})
