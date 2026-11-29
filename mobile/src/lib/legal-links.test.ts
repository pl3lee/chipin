import { describe, expect, it } from "vitest"

import { legalUrl } from "./legal-links"

describe("legalUrl", () => {
  it("points every policy page at the official site", () => {
    expect(legalUrl("privacy")).toBe("https://getchipin.app/privacy")
    expect(legalUrl("terms")).toBe("https://getchipin.app/terms")
    expect(legalUrl("support")).toBe("https://getchipin.app/support")
  })
})
