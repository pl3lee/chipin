import { describe, expect, it } from "vitest"

import type {
  InviteLinkDecision,
  InviteLinkSession,
  InviteLinkTarget,
  InviteServerTarget,
} from "./invite-server"
import { decideInviteLink, inviteLinkTarget } from "./invite-server"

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
    name: "reads the server of a join link",
    path: "chipin://join/abc123?server=https%3A%2F%2Fother.example.com",
  },
  {
    expected: {
      kind: "server",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "reads a server written with a trailing slash",
    path: "chipin://join/abc123?server=https%3A%2F%2Fother.example.com%2F",
  },
  {
    expected: {
      kind: "server",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "compares the host without its case",
    path: "chipin://join/abc123?server=https%3A%2F%2FOther.Example.COM",
  },
  {
    expected: {
      kind: "server",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "adds https to a bare host",
    path: "chipin://join/abc123?server=other.example.com",
  },
  {
    expected: {
      kind: "server",
      origin: "https://other.example.com",
      token: "abc123",
    },
    name: "reads the origin out of a full address",
    path: "chipin://join/abc123?server=https%3A%2F%2Fother.example.com%2Fjoin%2Fabc123",
  },
  {
    expected: {
      kind: "server",
      origin: "http://10.0.2.2:15173",
      token: "abc123",
    },
    name: "keeps the port of the server",
    path: "chipin://join/abc123?server=http%3A%2F%2F10.0.2.2%3A15173",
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

describe("decideInviteLink", () => {
  it.each(decisionCases)("$name", ({ expected, session, target }) => {
    expect(decideInviteLink(target, session)).toEqual(expected)
  })
})
