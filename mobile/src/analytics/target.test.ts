import { describe, expect, it } from "vitest"

import { parseAnalyticsTarget } from "./target"

describe("parseAnalyticsTarget", () => {
  it("reads the host and token the server announced", () => {
    expect(
      parseAnalyticsTarget({
        host: "https://us.i.posthog.com",
        token: "phc_example",
      })
    ).toEqual({ host: "https://us.i.posthog.com", token: "phc_example" })
  })

  it("reads no target from a server with analytics off", () => {
    expect(parseAnalyticsTarget(null)).toBeNull()
    expect(
      parseAnalyticsTarget({ host: "https://us.i.posthog.com" })
    ).toBeNull()
    expect(parseAnalyticsTarget({ host: "", token: "phc_example" })).toBeNull()
  })
})
