import { describe, expect, it } from "vitest"

import { profileIsDirty, validateProfileName } from "./settings-profile"

describe("validateProfileName", () => {
  it("requires a name", () => {
    expect(validateProfileName("   ")).toBe("Enter your name.")
  })

  it("caps the length after trimming", () => {
    expect(validateProfileName("  Ada  ")).toBeNull()
    expect(validateProfileName("a".repeat(81))).toBe(
      "Keep your name under 80 characters."
    )
  })
})

describe("profileIsDirty", () => {
  it("ignores surrounding whitespace but tracks the currency", () => {
    expect(
      profileIsDirty(
        { currency: "USD", name: " Ada " },
        { currency: "USD", name: "Ada" }
      )
    ).toBe(false)
    expect(
      profileIsDirty(
        { currency: "EUR", name: "Ada" },
        { currency: "USD", name: "Ada" }
      )
    ).toBe(true)
    expect(
      profileIsDirty(
        { currency: "USD", name: "Ada Lovelace" },
        { currency: "USD", name: "Ada" }
      )
    ).toBe(true)
  })
})
