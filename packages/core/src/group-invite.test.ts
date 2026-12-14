import { describe, expect, it } from "vitest"

import {
  absoluteInviteUrl,
  inviteJoinedMessage,
  invitePersonId,
  NEW_INVITE_MEMBER,
} from "./group-invite"

const people = [{ id: "placeholder-1", name: "Casey" }]

describe("invitePersonId", () => {
  it("requires a choice when there is no unique matching name", () => {
    expect(invitePersonId(people, null, "Jamie")).toBeNull()
    expect(
      invitePersonId(
        [...people, { id: "placeholder-2", name: "Casey" }],
        null,
        "Casey"
      )
    ).toBeNull()
  })

  it("prefills a single name match and respects an explicit choice", () => {
    expect(invitePersonId(people, null, " CASEY ")).toBe("placeholder-1")
    expect(invitePersonId(people, "placeholder-1", "Jamie")).toBe(
      "placeholder-1"
    )
    expect(invitePersonId(people, NEW_INVITE_MEMBER, "Casey")).toBe(
      NEW_INVITE_MEMBER
    )
    expect(invitePersonId(people, "missing-person", "Casey")).toBeNull()
    expect(invitePersonId([], null, "Jamie")).toBe(NEW_INVITE_MEMBER)
  })
})

describe("absoluteInviteUrl", () => {
  it("uses the current origin as a fallback for a relative invite path", () => {
    expect(absoluteInviteUrl("/join/token", "https://chipin.example")).toBe(
      "https://chipin.example/join/token"
    )
  })

  it("keeps the server's configured public invite host", () => {
    expect(
      absoluteInviteUrl(
        "https://public.example/join/token",
        "https://private.example"
      )
    ).toBe("https://public.example/join/token")
  })

  it("keeps the path when there is no origin to resolve it against", () => {
    expect(absoluteInviteUrl("/join/token", null)).toBe("/join/token")
    expect(absoluteInviteUrl("/join/token", "")).toBe("/join/token")
    expect(absoluteInviteUrl("", "https://chipin.example")).toBe("")
  })
})

describe("inviteJoinedMessage", () => {
  it("names the claimed placeholder", () => {
    expect(inviteJoinedMessage("Sunday suppers", "Sam Rivera")).toBe(
      "You are Sam Rivera in Sunday suppers."
    )
  })

  it("names only the group for a new person", () => {
    expect(inviteJoinedMessage("Sunday suppers", null)).toBe(
      "You joined Sunday suppers."
    )
    expect(inviteJoinedMessage("Sunday suppers")).toBe(
      "You joined Sunday suppers."
    )
  })
})
