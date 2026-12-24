import { describe, expect, it } from "vitest"

import type {
  InviteLinkDecision,
  InviteLinkSession,
  InviteLinkTarget,
  InviteServerTarget,
} from "./invite-server"
import {
  accessibleHome,
  decideInviteLink,
  inviteLinkTarget,
  inviteServerHref,
  inviteServerTargetFromUrl,
  parseInviteServerParams,
  pastedInvite,
} from "./invite-server"

const signedIn: InviteLinkSession = {
  origin: "https://chipin.example.com",
  token: "session-token",
}
const signedOut: InviteLinkSession = {
  origin: "https://chipin.example.com",
  token: null,
}
const noServer: InviteLinkSession = { origin: null, token: null }

const ownServer: InviteServerTarget = {
  origin: "https://chipin.example.com",
  token: "abc123",
}
const otherServer: InviteServerTarget = {
  origin: "https://other.example.com",
  token: "abc123",
}

type TargetCase = {
  expected: InviteLinkTarget
  name: string
  path: string
}

const targetCases: TargetCase[] = [
  {
    expected: { kind: "none", path: "chipin://join/abc123" },
    name: "leaves a link without a server alone",
    path: "chipin://join/abc123",
  },
  {
    expected: {
      kind: "server",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "normalizes the server of a join link",
    path: "chipin://join/abc123?server=https%3A%2F%2Fother.example.com",
  },
  {
    expected: {
      kind: "server",
      origin: "http://10.0.2.2:15173",
      token: "abc123",
    },
    name: "reads a path without a scheme",
    path: "/join/abc123?server=http://10.0.2.2:15173",
  },
  {
    expected: {
      kind: "server",
      origin: "http://[2001:db8::1]:15173",
      token: "abc123",
    },
    name: "accepts a bracketed IPv6 server",
    path: "chipin://join/abc123?server=http%3A%2F%2F%5B2001%3Adb8%3A%3A1%5D%3A15173",
  },
  {
    expected: { kind: "none", path: "chipin://join/abc123" },
    name: "drops a malformed server host",
    path: "chipin://join/abc123?server=https%3A%2F%2F%28chipin.example.com",
  },
  {
    expected: { kind: "none", path: "chipin://join/abc123" },
    name: "drops a value that is not an address",
    path: "chipin://join/abc123?server=not%20an%20address",
  },
  {
    expected: { kind: "none", path: "chipin://join/abc123" },
    name: "drops a protocol it cannot use",
    path: "chipin://join/abc123?server=ftp%3A%2F%2Fother.example.com",
  },
  {
    expected: { kind: "none", path: "chipin://join/abc123?x=1" },
    name: "keeps the other parameters of a dropped value",
    path: "chipin://join/abc123?x=1&server=other.example.com%20nope",
  },
  {
    expected: {
      kind: "none",
      path: "chipin://settings?server=https%3A%2F%2Fother.example.com",
    },
    name: "leaves a path that is not an invite alone",
    path: "chipin://settings?server=https%3A%2F%2Fother.example.com",
  },
  {
    expected: {
      kind: "none",
      path: "chipin://join/?server=https%3A%2F%2Fother.example.com",
    },
    name: "leaves a join path without a token alone",
    path: "chipin://join/?server=https%3A%2F%2Fother.example.com",
  },
]

type DecisionCase = {
  expected: InviteLinkDecision
  name: string
  session: InviteLinkSession
  target: InviteServerTarget
}

const decisionCases: DecisionCase[] = [
  {
    expected: { kind: "open", token: "abc123" },
    name: "opens the join screen on this device's own server",
    session: signedIn,
    target: ownServer,
  },
  {
    expected: { kind: "open", token: "abc123" },
    name: "matches its own server however it was recorded",
    session: { origin: "https://ChipIn.Example.com/", token: "session-token" },
    target: ownServer,
  },
  {
    expected: { kind: "keep-invite", token: "abc123" },
    name: "keeps the invite on its own server when signed out",
    session: signedOut,
    target: ownServer,
  },
  {
    expected: {
      kind: "confirm",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "confirms another server when signed in",
    session: signedIn,
    target: otherServer,
  },
  {
    expected: {
      kind: "confirm",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "confirms another server when signed out",
    session: signedOut,
    target: otherServer,
  },
  {
    expected: {
      kind: "confirm",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "confirms when no server is chosen yet",
    session: noServer,
    target: otherServer,
  },
  {
    expected: {
      kind: "confirm",
      origin: "http://10.0.2.2:15173",
      token: "abc123",
    },
    name: "confirms another port on this device's host",
    session: { origin: "http://10.0.2.2:18080", token: "session-token" },
    target: { origin: "http://10.0.2.2:15173", token: "abc123" },
  },
]

describe("inviteLinkTarget", () => {
  it.each(targetCases)("$name", ({ expected, path }) => {
    expect(inviteLinkTarget(path)).toEqual(expected)
  })
})

describe("pastedInvite", () => {
  it.each([
    "https://other.example.com/join/abc123",
    "other.example.com/join/abc123/?detail=1",
    "chipin://join/abc123?server=https%3A%2F%2Fother.example.com",
  ])("keeps the server in %s", (value) => {
    expect(pastedInvite(value)).toEqual(otherServer)
  })

  it.each([
    "abc123",
    "/join/abc123",
    "chipin://join/abc123",
    "chipin://join/abc123?server=not%20a%20server",
  ])("keeps the current server for %s", (value) => {
    expect(pastedInvite(value)).toEqual({ origin: null, token: "abc123" })
  })

  it.each([
    "(https://other.example.com/join/abc123)",
    "<https://other.example.com/join/abc123>",
    '"https://other.example.com/join/abc123"',
    "See (https://other.example.com/join/abc123).",
    "Join:https://other.example.com/join/abc123",
    "(chipin://join/abc123?server=https%3A%2F%2Fother.example.com)",
  ])("keeps the server in wrapped link %s", (value) => {
    expect(pastedInvite(value)).toEqual(otherServer)
  })

  it("keeps the server in a bare host wrapped in parentheses", () => {
    expect(pastedInvite("(other.example.com/join/abc123)")).toEqual(otherServer)
  })

  it("rejects a candidate whose host is not a valid host", () => {
    expect(pastedInvite("https://(chipin.example.com/join/abc123")).toBeNull()
  })

  it("checks the invite path before an explicit server parameter", () => {
    expect(
      pastedInvite(
        "https://other.example.com/join/abc123/extra?server=https%3A%2F%2Fother.example.com"
      )
    ).toBeNull()
  })

  it("keeps an IPv6 invite link whole", () => {
    expect(pastedInvite("http://[2001:db8::1]:15173/join/abc123")).toEqual({
      origin: "http://[2001:db8::1]:15173",
      token: "abc123",
    })
  })

  it("rejects a malformed server host on the paste path", () => {
    expect(
      pastedInvite(
        "https://other.example.com/join/abc123?server=https%3A%2F%2F%28chipin.example.com"
      )
    ).toEqual(otherServer)
  })

  it("does not treat prose words as a bare token", () => {
    expect(pastedInvite("A message with no invite")).toBeNull()
  })

  it("keeps the link's server when text wraps around it", () => {
    expect(
      pastedInvite("Join my group: https://other.example.com/join/abc123")
    ).toEqual(otherServer)
    expect(
      pastedInvite("Join my group: https://other.example.com/join/abc123.")
    ).toEqual(otherServer)
  })

  it("resolves an unescaped server in a relative link, like the tap path", () => {
    expect(pastedInvite("/join/abc123?server=http://10.0.2.2:15173")).toEqual({
      origin: "http://10.0.2.2:15173",
      token: "abc123",
    })
  })

  it("ignores a value that cannot be a server, like a tapped link", () => {
    expect(
      pastedInvite(
        "https://other.example.com/join/abc123?server=not%20a%20server"
      )
    ).toEqual(otherServer)
  })

  it.each([
    "https://other.example.com/settings?next=/join/abc123",
    "https://other.example.com/join/abc123/extra",
    "/join/abc123/extra",
    "ftp://other.example.com/join/abc123",
  ])("rejects %s", (value) => {
    expect(pastedInvite(value)).toBeNull()
  })
})

describe("pasted invite drafts", () => {
  const token = "A".repeat(43)

  it.each([
    "https",
    "https://other.example.com/join/",
    "abc123",
    "https://other.example.com/join/abc123",
  ])("waits for a complete draft: %s", (draft) => {
    expect(pastedInvite(draft, { draft: true })).toBeNull()
  })

  it("previews a complete token or link while typing", () => {
    expect(pastedInvite(token, { draft: true })).toEqual({
      origin: null,
      token,
    })
    expect(
      pastedInvite(`https://other.example.com/join/${token}`, { draft: true })
    ).toEqual({
      origin: otherServer.origin,
      token,
    })
  })

  it("preserves older opaque tokens when explicitly submitted or pasted", () => {
    expect(pastedInvite("abc123")).toEqual({ origin: null, token: "abc123" })
    expect(pastedInvite("https://other.example.com/join/abc123")).toEqual(
      otherServer
    )
    expect(pastedInvite("https://")).toBeNull()
  })
})

describe("decideInviteLink", () => {
  it.each(decisionCases)("$name", ({ expected, session, target }) => {
    expect(decideInviteLink(target, session)).toEqual(expected)
  })
})

describe("accessibleHome", () => {
  it.each([
    {
      expected: "/connect",
      name: "goes to the connect screen with no server",
      session: noServer,
    },
    {
      expected: "/sign-in",
      name: "goes to the sign-in screen when signed out",
      session: signedOut,
    },
    { expected: "/", name: "goes home when signed in", session: signedIn },
  ])("$name", ({ expected, session }) => {
    expect(accessibleHome(session)).toBe(expected)
  })
})

describe("the confirmation route", () => {
  it("round trips a target through its href", () => {
    const href = inviteServerHref(otherServer)
    const query = new URLSearchParams(href.slice(href.indexOf("?") + 1))

    expect(
      parseInviteServerParams({
        origin: query.get("origin") ?? undefined,
        token: query.get("token") ?? undefined,
      })
    ).toEqual(otherServer)
  })

  it.each([
    {
      name: "reads an Expo Go route URL",
      url: "exp://10.0.2.2:8083/--/invite-server?origin=http://10.0.2.2:29481&token=abc123",
    },
    {
      name: "reads a percent-encoded route URL",
      url: "exp://10.0.2.2:8083/--/invite-server?origin=http%3A%2F%2F10.0.2.2%3A29481&token=abc123",
    },
    {
      name: "reads a server parameter",
      url: "chipin://join/abc123?server=http%3A%2F%2F10.0.2.2%3A29481",
    },
  ])("$name", ({ url }) => {
    expect(inviteServerTargetFromUrl(url)).toEqual({
      origin: "http://10.0.2.2:29481",
      token: "abc123",
    })
    expect(inviteServerTargetFromUrl(null)).toBeNull()
    expect(inviteServerTargetFromUrl("not a url")).toBeNull()
  })

  it("returns nothing for missing or invalid parameters", () => {
    expect(parseInviteServerParams({})).toBeNull()
    expect(
      parseInviteServerParams({ origin: "https://other.example.com" })
    ).toBeNull()
    expect(parseInviteServerParams({ origin: "", token: "abc123" })).toBeNull()
    expect(
      parseInviteServerParams({ origin: "not an address", token: "abc123" })
    ).toBeNull()
    expect(
      parseInviteServerParams({
        origin: "https://other.example.com",
        token: "not a token",
      })
    ).toBeNull()
  })
})
