import { describe, expect, it } from "vitest"

import { cleanSignInCode, emailSignInMessage } from "./email-sign-in"

describe("email sign-in helpers", () => {
  it("cleans formatted codes before keeping six digits", () => {
    expect(cleanSignInCode("123 456")).toBe("123456")
    expect(cleanSignInCode("12-34-56-7")).toBe("123456")
  })

  it("uses the fallback for an unknown error key", () => {
    expect(emailSignInMessage("unknown")).toBe("Sign-in failed. Try again.")
  })
})
