import { describe, expect, it } from "vitest"

import {
  cleanSignInCode,
  emailSignInMessage,
  formatSignInCodeCountdown,
} from "./email-sign-in"

describe("email sign-in helpers", () => {
  it("cleans formatted codes before keeping six digits", () => {
    expect(cleanSignInCode("123 456")).toBe("123456")
    expect(cleanSignInCode("12-34-56-7")).toBe("123456")
  })

  it.each([
    [60, "1:00"],
    [9, "0:09"],
    [0, "0:00"],
  ])("formats %i seconds as %s", (seconds, label) => {
    expect(formatSignInCodeCountdown(seconds)).toBe(label)
  })

  it("uses the fallback for an unknown error key", () => {
    expect(emailSignInMessage("unknown")).toBe("Sign-in failed. Try again.")
  })
})
