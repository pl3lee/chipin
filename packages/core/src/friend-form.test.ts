import { describe, expect, it } from "vitest"

import {
  addFriendBody,
  friendAddedMessage,
  friendDiscardCopy,
  friendFormIsDirty,
  validateFriendInput,
} from "./friend-form"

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

describe("friendFormIsDirty", () => {
  it("is dirty when a name or email has unsaved text", () => {
    expect(friendFormIsDirty({ email: "", name: "Sam" })).toBe(true)
    expect(friendFormIsDirty({ email: " sam@example.com ", name: "" })).toBe(
      true
    )
  })

  it("is clean when both fields are blank", () => {
    expect(friendFormIsDirty({ email: "  ", name: "" })).toBe(false)
  })

  it("owns the discard wording", () => {
    expect(friendDiscardCopy).toEqual({
      body: "Your changes will be lost.",
      cancel: "Keep editing",
      confirm: "Discard",
      title: "Discard this friend?",
    })
  })
})

describe("friendAddedMessage", () => {
  it("gives the next step after adding a friend", () => {
    expect(friendAddedMessage("Sam Rivera")).toBe(
      "Sam Rivera is on your list. Add an expense with them, or share an invite so they can sign in."
    )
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
