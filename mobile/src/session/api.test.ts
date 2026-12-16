import { afterEach, describe, expect, it, vi } from "vitest"
import {
  exchangeCodeForToken,
  fetchLocalBypassToken,
  requestAppleSession,
  requestLogout,
} from "./api"

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit]

const stubFetch = (mocked: ReturnType<typeof vi.fn<typeof fetch>>): void => {
  vi.stubGlobal("fetch", mocked)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("session requests", () => {
  it("stay out of the device's cookie jar", async () => {
    const mocked = vi.fn<typeof fetch>(async (input) => {
      const url = String(input)
      if (url.endsWith("/auth/mobile/token")) {
        return new Response(JSON.stringify({ sessionToken: "code-token" }))
      }
      if (url.endsWith("/v1/auth/apple/mobile")) {
        return new Response(JSON.stringify({ session_token: "apple-token" }))
      }

      return new Response(null, { status: 204 })
    })
    stubFetch(mocked)

    const origin = "https://chipin.example.com"
    await exchangeCodeForToken(origin, "handoff-code", "code-verifier")
    await requestAppleSession(origin, {
      authorization_code: "apple-code",
      identity_token: "identity-token",
      nonce: "raw-nonce",
    })
    await requestLogout(origin, "session-token")

    expect(
      mocked.mock.calls.map(([input, init]) => [
        String(input),
        init?.credentials,
      ])
    ).toEqual([
      [`${origin}/auth/mobile/token`, "omit"],
      [`${origin}/v1/auth/apple/mobile`, "omit"],
      [`${origin}/v1/auth/logout`, "omit"],
    ])
  })
})

describe("fetchLocalBypassToken", () => {
  it("asks for a session without the http cache, which drops the header", async () => {
    const mocked = vi.fn<typeof fetch>(async () => {
      const response = new Response(JSON.stringify({ id: "p1" }), {
        headers: { Authorization: "Bearer token-123" },
      })
      return response
    })
    stubFetch(mocked)

    await expect(fetchLocalBypassToken("http://127.0.0.1:15173")).resolves.toBe(
      "token-123"
    )

    const call = mocked.mock.calls.at(0) as FetchArgs | undefined
    expect(call?.[1]?.cache).toBe("no-store")
    expect(call?.[1]?.credentials).toBe("omit")
  })

  it("reports a server that answers without a session", async () => {
    stubFetch(
      vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }))
    )

    await expect(
      fetchLocalBypassToken("http://127.0.0.1:15173")
    ).rejects.toThrow("That server did not issue a session. Try again.")
  })
})
