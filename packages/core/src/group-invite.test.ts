import { describe, expect, it } from "vitest"

import {
  absoluteGroupInviteUrl,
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

describe("absoluteGroupInviteUrl", () => {
  it("uses the current origin as a fallback for a relative invite path", () => {
    expect(
      absoluteGroupInviteUrl("/join/token", "https://chipin.example")
    ).toBe("https://chipin.example/join/token")
  })

  it("keeps the server's configured public invite host", () => {
    expect(
      absoluteGroupInviteUrl(
        "https://public.example/join/token",
        "https://private.example"
      )
    ).toBe("https://public.example/join/token")
  })
})
