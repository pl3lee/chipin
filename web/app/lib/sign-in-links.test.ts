import { describe, expect, it } from "vitest"

import { signInPath } from "./sign-in-links"

describe("signInPath", () => {
  it("keeps the group invite and its return path for either provider", () => {
    expect(signInPath("apple", "/join/invite-token", "invite-token")).toBe(
      "/auth/apple/start?return_to=%2Fjoin%2Finvite-token&invite=invite-token"
    )
    expect(signInPath("google", "/join/invite-token", "invite-token")).toBe(
      "/auth/google/start?return_to=%2Fjoin%2Finvite-token&invite=invite-token"
    )
  })

  it("does not invent empty query parameters", () => {
    expect(signInPath("apple")).toBe("/auth/apple/start")
    expect(signInPath("google", "", null)).toBe("/auth/google/start")
  })
})
