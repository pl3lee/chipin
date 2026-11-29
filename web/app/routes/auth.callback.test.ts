import { describe, expect, it } from "vitest"

import { createOAuthState } from "~/lib/oauth-state.server"
import { loader } from "./auth.callback"

const callbackRequest = (search: string, cookie: string) =>
  new Request(`http://localhost:5179/auth/callback${search}`, {
    headers: { Cookie: cookie },
  })

const cookieValue = (setCookie: string | null) =>
  (setCookie ?? "").split(";")[0] ?? ""

describe("auth/callback", () => {
  it("signs the person in and returns them to where they were going", async () => {
    const state = await createOAuthState("/app/groups")

    const response = (await loader({
      request: callbackRequest(
        `?state=${state.value}&sessionToken=session-token`,
        cookieValue(state.cookie)
      ),
    } as never)) as Response

    expect(response.headers.get("Location")).toBe("/app/groups")
    expect(response.headers.get("Set-Cookie")).toContain("chipin_session")
  })

  it("carries an Apple refusal back to the sign-in page", async () => {
    const state = await createOAuthState("/app")

    const response = (await loader({
      request: callbackRequest(
        `?error=apple_auth_failed&state=${state.value}`,
        cookieValue(state.cookie)
      ),
    } as never)) as Response

    expect(response.headers.get("Location")).toBe("/?error=apple_auth_failed")
  })

  it("refuses a callback whose state does not match this browser", async () => {
    const state = await createOAuthState("/app")

    const response = (await loader({
      request: callbackRequest(
        "?state=another-state&sessionToken=session-token",
        cookieValue(state.cookie)
      ),
    } as never)) as Response

    expect(response.headers.get("Location")).toBe("/?error=google_auth_failed")
  })
})
