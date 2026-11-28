import { describe, expect, it } from "vitest"

import { addFriendBody, validateFriendInput } from "./friend-form"

describe("validateFriendInput", () => {
  it("requires a name", () => {
    expect(validateFriendInput({ email: "", name: "  " })).toEqual({
      name: "Enter a name.",
    })
  })

  it("limits the name length", () => {
    expect(validateFriendInput({ email: "", name: "a".repeat(81) })).toEqual({
      name: "Keep the name under 80 characters.",
    })
  })

  it("checks an optional email", () => {
    expect(validateFriendInput({ email: "not-an-email", name: "Sam" })).toEqual(
      { email: "Enter a valid email address." }
    )
    expect(
      validateFriendInput({ email: "sam@example.com", name: "Sam" })
    ).toEqual({})
  })
})

describe("addFriendBody", () => {
  it("trims the name and includes a real email", () => {
    expect(
      addFriendBody({ email: " sam@example.com ", name: " Sam Rivera " })
    ).toEqual({ email: "sam@example.com", name: "Sam Rivera" })
  })

  it("omits an empty email", () => {
    expect(addFriendBody({ email: "   ", name: "Sam" })).toEqual({
      name: "Sam",
    })
  })
})
