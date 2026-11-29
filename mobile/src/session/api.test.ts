import { afterEach, describe, expect, it, vi } from "vitest"

import { fetchLocalBypassToken } from "./api"

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit]

const stubFetch = (mocked: ReturnType<typeof vi.fn<typeof fetch>>): void => {
  vi.stubGlobal("fetch", mocked)
}

afterEach(() => {
  vi.unstubAllGlobals()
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
