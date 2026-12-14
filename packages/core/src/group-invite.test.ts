import { describe, expect, it } from "vitest"

import {
  absoluteInviteUrl,
  formatInviteNameList,
  inviteChoice,
  inviteClaimBody,
  inviteClaimInfoBody,
  inviteJoinedMessage,
  inviteJoinLabel,
  inviteNewPersonDescription,
  invitePeopleBody,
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
  it("interpolates the group and the signed-in identity", () => {
    expect(inviteClaimBody("Sunday suppers")).toBe(
      "These people are in Sunday suppers. Pick yourself to keep their expenses."
    )
    expect(inviteNewPersonDescription("kai@example.com")).toBe(
      "Join as a new person: kai@example.com"
    )
  })

  it("explains what claiming does for the named placeholder", () => {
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

describe("formatInviteNameList", () => {
  it("joins one, two and three names", () => {
    expect(formatInviteNameList([])).toBe("")
    expect(formatInviteNameList(["Noor"])).toBe("Noor")
    expect(formatInviteNameList(["Noor", "Sam"])).toBe("Noor and Sam")
    expect(formatInviteNameList(["A", "B", "C"])).toBe("A, B and C")
  })

  it("summarises more than three names with the first two", () => {
    expect(formatInviteNameList(["A", "B", "C", "D"])).toBe("A, B and 2 others")
    expect(formatInviteNameList(["A", "B", "C", "D", "E"])).toBe(
      "A, B and 3 others"
    )
  })
})

describe("invitePeopleBody", () => {
  it("names the placeholders who can join", () => {
    expect(invitePeopleBody(["Noor", "Sam"])).toBe(
      "Share a link so Noor and Sam can join."
    )
  })

  it("falls back to people when there are no placeholders", () => {
    expect(invitePeopleBody([])).toBe("Share a link so people can join.")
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
