import { describe, expect, it } from "vitest"

import { connectedOn, lastUsedLabel } from "./agent-access"

describe("lastUsedLabel", () => {
  it("says Not used yet for a connection that never called the API", () => {
    expect(lastUsedLabel(null)).toBe("Not used yet")
    expect(lastUsedLabel("not a date")).toBe("Not used yet")
  })

  it("names the relative time it was last used", () => {
    const now = new Date("2026-12-05T12:00:00Z").getTime()

    expect(lastUsedLabel("2026-12-03T12:00:00Z", now)).toBe(
      "Last used 2 days ago"
    )
    expect(lastUsedLabel("2026-12-05T11:58:00Z", now)).toBe(
      "Last used 2 minutes ago"
    )
    expect(lastUsedLabel("2026-12-05T11:59:40Z", now)).toBe(
      "Last used just now"
    )
  })
})

describe("connectedOn", () => {
  it("writes the day a connection was approved", () => {
    expect(connectedOn("2026-12-05T12:00:00Z")).toBe("Dec 5, 2026")
  })
})
