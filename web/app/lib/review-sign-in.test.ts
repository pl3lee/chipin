import { describe, expect, it } from "vitest"

import { reviewSignInFailure, reviewSignInMessage } from "./review-sign-in"

describe("reviewSignInFailure", () => {
  it("reads the two answers the sign-in explains in its own words", () => {
    expect(reviewSignInFailure(401)).toBe("invalid_credentials")
    expect(reviewSignInFailure(429)).toBe("too_many_attempts")
  })

  it("keeps every other answer a generic failure", () => {
    expect(reviewSignInFailure(500)).toBe("failed")
    expect(reviewSignInFailure(404)).toBe("failed")
  })
})

describe("reviewSignInMessage", () => {
  it("says what to do about each failure", () => {
    expect(reviewSignInMessage("invalid_credentials")).toBe(
      "Wrong email or password."
    )
    expect(reviewSignInMessage("too_many_attempts")).toBe(
      "Too many attempts. Try again in 15 minutes."
    )
    expect(reviewSignInMessage("failed")).toBe("Sign-in failed. Try again.")
  })
})
