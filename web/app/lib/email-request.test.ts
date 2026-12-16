import { describe, expect, it } from "vitest"

import { isSameSiteEmailRequest } from "./email-request"

describe("isSameSiteEmailRequest", () => {
  it("allows same-origin requests", () => {
    expect(
      isSameSiteEmailRequest(
        new Request("https://chipin.test/auth/email", {
          headers: { "Sec-Fetch-Site": "same-origin" },
        })
      )
    ).toBe(true)
  })

  it("refuses cross-site requests", () => {
    expect(
      isSameSiteEmailRequest(
        new Request("https://chipin.test/auth/email", {
          headers: { "Sec-Fetch-Site": "cross-site" },
        })
      )
    ).toBe(false)
  })

  it("allows requests without origin headers", () => {
    expect(
      isSameSiteEmailRequest(new Request("https://chipin.test/auth/email"))
    ).toBe(true)
  })
})
