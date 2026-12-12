import { describe, expect, it } from "vitest"
import {
  clientHost,
  connectedDateLabel,
  connectionAccessLabel,
  connectionMeta,
  lastUsedLabel,
  READ_ACCESS_LINE,
  scopeAccessLines,
  WRITE_ACCESS_LINE,
} from "./agent-connection"
import type { OAuthClientBody } from "./generated/model"

const now = new Date(2026, 3, 2, 12)
const isoAtLocalNoon = (
  year: number,
  monthIndex: number,
  day: number
): string => new Date(year, monthIndex, day, 12).toISOString()
const ago = (milliseconds: number): string =>
  new Date(now.getTime() - milliseconds).toISOString()

describe("scopeAccessLines", () => {
  it("names the access a scope set allows, read before write", () => {
    expect(scopeAccessLines(["api.write"])).toEqual([WRITE_ACCESS_LINE])
    expect(scopeAccessLines(["api.write", "api.read"])).toEqual([
      READ_ACCESS_LINE,
      WRITE_ACCESS_LINE,
    ])
    expect(scopeAccessLines(["api.read", "api.read"])).toEqual([
      READ_ACCESS_LINE,
    ])
    expect(scopeAccessLines(["api.unknown"])).toEqual([])
    expect(scopeAccessLines([])).toEqual([])
    expect(scopeAccessLines(null)).toEqual([])
  })
})

describe("connectionAccessLabel", () => {
  it("reads read-only unless the write scope is held", () => {
    expect(connectionAccessLabel(["api.read"])).toBe("Can read")
    expect(connectionAccessLabel(null)).toBe("Can read")
    expect(connectionAccessLabel(["api.read", "api.write"])).toBe(
      "Can read and change"
    )
  })
})

describe("clientHost", () => {
  const client = (overrides: Partial<OAuthClientBody>): OAuthClientBody => ({
    id: "cic_abc",
    kind: "registered",
    logo_uri: null,
    name: "Claude Code",
    uri: null,
    verified_host: null,
    ...overrides,
  })

  it("shows the host the server verified, trimmed", () => {
    expect(
      clientHost(
        client({ uri: "https://claude.ai", verified_host: " claude.ai " })
      )
    ).toBe("claude.ai")
  })

  it("shows no host when the server verified none, whatever URI the client chose", () => {
    expect(clientHost(client({ uri: "https://claude.ai" }))).toBeNull()
    expect(
      clientHost(client({ uri: "https://cursor.com/mcp/metadata" }))
    ).toBeNull()
    expect(clientHost(client({ verified_host: "  " }))).toBeNull()
    expect(clientHost(client({}))).toBeNull()
  })
})

describe("connectedDateLabel", () => {
  it("shows the day the connection was approved", () => {
    expect(connectedDateLabel(isoAtLocalNoon(2026, 2, 30))).toBe(
      "Connected Mar 30, 2026"
    )
    expect(connectedDateLabel("not a date")).toBe("")
  })
})

describe("lastUsedLabel", () => {
  it("says not used yet when the agent never called", () => {
    expect(lastUsedLabel(null, now)).toBe("Not used yet")
    expect(lastUsedLabel("2026-13-45T99:00:00Z", now)).toBe("Not used yet")
  })

  it("reads as the time since the last call", () => {
    expect(lastUsedLabel(ago(30_000), now)).toBe("Last used just now")
    expect(lastUsedLabel(ago(5 * 60_000), now)).toBe("Last used 5 minutes ago")
    expect(lastUsedLabel(ago(3_600_000), now)).toBe("Last used 1 hour ago")
    expect(lastUsedLabel(ago(27 * 3_600_000), now)).toBe("Last used 1 day ago")
    expect(lastUsedLabel(ago(4 * 86_400_000), now)).toBe("Last used 4 days ago")
  })

  it("falls back to the date after a week", () => {
    expect(lastUsedLabel(isoAtLocalNoon(2026, 2, 1), now)).toBe(
      "Last used Mar 1, 2026"
    )
  })
})

describe("connectionMeta", () => {
  it("pairs the connection date with the last use", () => {
    expect(connectionMeta(isoAtLocalNoon(2026, 2, 30), null, now)).toBe(
      "Connected Mar 30, 2026 · Not used yet"
    )
    expect(
      connectionMeta(isoAtLocalNoon(2026, 2, 30), ago(5 * 60_000), now)
    ).toBe("Connected Mar 30, 2026 · Last used 5 minutes ago")
    expect(connectionMeta("not a date", null, now)).toBe("Not used yet")
  })
})
