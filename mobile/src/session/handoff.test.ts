import { existsSync } from "node:fs"
import { fileURLToPath } from "node:url"

import { describe, expect, it } from "vitest"

import { browserSignInRedirectPath, browserSignInStartUrl } from "./handoff"

const start = {
  codeChallenge: "challenge",
  invite: null,
  redirectUri: `chipin://${browserSignInRedirectPath}`,
  state: "app-state",
}

const read = (url: string) => {
  const parsed = new URL(url)
  return {
    pathname: parsed.pathname,
    search: parsed.searchParams,
  }
}

describe("browserSignInStartUrl", () => {
  it("names the provider the person picked", () => {
    const { pathname, search } = read(
      browserSignInStartUrl("https://getchipin.app", "apple", start)
    )

    expect(pathname).toBe("/auth/mobile/start")
    expect(search.get("provider")).toBe("apple")
    expect(search.get("redirect_uri")).toBe(
      `chipin://${browserSignInRedirectPath}`
    )
    expect(search.get("state")).toBe("app-state")
    expect(search.get("code_challenge")).toBe("challenge")
    expect(search.get("code_challenge_method")).toBe("S256")
    expect(search.get("invite")).toBeNull()
  })

  it("carries a pending group invite into the handoff", () => {
    const { search } = read(
      browserSignInStartUrl("https://getchipin.app", "google", {
        ...start,
        invite: "invite-token",
      })
    )

    expect(search.get("provider")).toBe("google")
    expect(search.get("invite")).toBe("invite-token")
  })
})

describe("browserSignInRedirectPath", () => {
  it("returns to a route the app defines", () => {
    const route = fileURLToPath(
      new URL(`../app/${browserSignInRedirectPath}.tsx`, import.meta.url)
    )

    expect(existsSync(route)).toBe(true)
  })
})
