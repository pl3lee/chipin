import { describe, expect, it } from "vitest"

import {
  absoluteInviteUrl,
  INVITE_CLAIM_BODY,
  INVITE_CLAIM_INFO_TITLE,
  INVITE_CLAIM_TITLE,
  INVITE_MATCH_BADGE,
  INVITE_NEW_PERSON_LABEL,
  INVITE_PLACEHOLDER_DESCRIPTION,
  inviteChoice,
  inviteClaimInfoBody,
  inviteJoinedMessage,
  inviteJoinLabel,
  inviteNewPersonDescription,
  NEW_INVITE_MEMBER,
} from "./group-invite"

const casey = { id: "placeholder-1", name: "Casey" }
const people = [casey]

describe("inviteChoice", () => {
  it("requires a choice when there is no unique matching name", () => {
    expect(inviteChoice(people, null, "Jamie")).toEqual({
      choice: { kind: "pending" },
      matchedPersonId: null,
    })
    expect(
      inviteChoice(
        [...people, { id: "placeholder-2", name: "Casey" }],
        null,
        "Casey"
      )
    ).toEqual({ choice: { kind: "pending" }, matchedPersonId: null })
  })

  it("prefills a single name match and respects an explicit choice", () => {
    expect(inviteChoice(people, null, " CASEY ")).toEqual({
      choice: { kind: "claim", person: casey },
      matchedPersonId: "placeholder-1",
    })
    expect(inviteChoice(people, "placeholder-1", "Jamie")).toEqual({
      choice: { kind: "claim", person: casey },
      matchedPersonId: null,
    })
    expect(inviteChoice(people, NEW_INVITE_MEMBER, "Casey")).toEqual({
      choice: { kind: "new" },
      matchedPersonId: "placeholder-1",
    })
    expect(inviteChoice(people, "missing-person", "Casey")).toEqual({
      choice: { kind: "pending" },
      matchedPersonId: "placeholder-1",
    })
    expect(inviteChoice([], null, "Jamie")).toEqual({
      choice: { kind: "new" },
      matchedPersonId: null,
    })
  })
})

describe("claim screen copy", () => {
  it("names the title, body, badge and rows", () => {
    expect(INVITE_CLAIM_TITLE).toBe("Which one is you?")
    expect(INVITE_CLAIM_BODY("Sunday suppers")).toBe(
      "These people are in Sunday suppers. Pick yourself to keep their expenses."
    )
    expect(INVITE_MATCH_BADGE).toBe("Matches your name")
    expect(INVITE_NEW_PERSON_LABEL).toBe("I'm not on this list")
    expect(inviteNewPersonDescription("kai@example.com")).toBe(
      "Join as a new person: kai@example.com"
    )
    expect(INVITE_PLACEHOLDER_DESCRIPTION).toBe("Placeholder in this group")
  })

  it("explains what claiming does", () => {
    expect(INVITE_CLAIM_INFO_TITLE).toBe("Claiming keeps their expenses")
    expect(inviteClaimInfoBody("Sam Rivera")).toBe(
      "You will see every expense Sam Rivera added, and their balances move to you."
    )
  })

  it("names the choice on the button", () => {
    expect(
      inviteJoinLabel({ kind: "claim", person: casey }, "Sunday suppers")
    ).toBe("Join as Casey")
    expect(inviteJoinLabel({ kind: "new" }, "Sunday suppers")).toBe(
      "Join Sunday suppers"
    )
    expect(inviteJoinLabel({ kind: "pending" }, "Sunday suppers")).toBe(
      "Join Sunday suppers"
    )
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
  })
})
