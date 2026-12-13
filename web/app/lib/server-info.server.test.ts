import { afterEach, describe, expect, it, vi } from "vitest"

import { offersAuthProvider, readServerInfo } from "./server-info.server"

const jsonResponse = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    headers: { "Content-Type": "application/json" },
    status,
  })

const stubFetch = (response: Response | Error) => {
  const fetchMock = vi.fn((_url: string, _init?: RequestInit) =>
    response instanceof Error
      ? Promise.reject(response)
      : Promise.resolve(response)
  )
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("readServerInfo", () => {
  it("reads the providers the server offers", async () => {
    stubFetch(
      jsonResponse({
        api_version: 1,
        auth_providers: ["google", "apple", "review", "carrier-pigeon"],
        service: "chipin",
        signup_mode: "invited",
      })
    )

    const serverInfo = await readServerInfo()

    expect(serverInfo).toEqual({
      analytics: null,
      authProviders: ["google", "apple", "review"],
      service: "chipin",
      signupMode: "invited",
      telemetry: null,
    })
    expect(offersAuthProvider(serverInfo, "apple")).toBe(true)
    expect(offersAuthProvider(serverInfo, "review")).toBe(true)
  })

  it("hides Apple on a server that only signs people in with Google", async () => {
    stubFetch(
      jsonResponse({
        api_version: 1,
        auth_providers: ["google"],
        service: "chipin",
        signup_mode: "open",
      })
    )

    const serverInfo = await readServerInfo()

    expect(offersAuthProvider(serverInfo, "apple")).toBe(false)
    expect(offersAuthProvider(serverInfo, "google")).toBe(true)
    expect(offersAuthProvider(serverInfo, "review")).toBe(false)
  })

  it("falls back to Google when the server has no /v1/server", async () => {
    stubFetch(jsonResponse({ detail: "not found" }, 404))

    expect(await readServerInfo()).toEqual({
      analytics: null,
      authProviders: ["google"],
      service: "chipin",
      signupMode: "open",
      telemetry: null,
    })
  })

  it("reads the analytics target the server announces", async () => {
    stubFetch(
      jsonResponse({
        analytics: {
          posthog_host: "https://us.i.posthog.com",
          posthog_token: "phc_example",
        },
        api_version: 1,
        auth_providers: ["google"],
        service: "chipin",
        signup_mode: "open",
      })
    )

    const serverInfo = await readServerInfo()

    expect(serverInfo.analytics).toEqual({
      posthogHost: "https://us.i.posthog.com",
      posthogToken: "phc_example",
    })
  })

  it("reads validated telemetry and fails closed on malformed discovery", async () => {
    const telemetry = {
      environment: "production",
      errors: true,
      events: true,
      logs: true,
      posthog_host: "https://eu.posthog.example",
      posthog_token: "phc_example",
      provider: "posthog",
      release: "abc123",
      replay_rate: 0.25,
    }
    stubFetch(
      jsonResponse({
        auth_providers: ["google"],
        service: "chipin",
        signup_mode: "open",
        telemetry,
      })
    )
    expect((await readServerInfo()).telemetry).toEqual(telemetry)
    stubFetch(
      jsonResponse({
        auth_providers: ["google"],
        service: "chipin",
        signup_mode: "open",
        telemetry: { ...telemetry, provider: "carrier-pigeon" },
      })
    )
    expect((await readServerInfo()).telemetry).toBeNull()
    stubFetch(
      jsonResponse({
        auth_providers: ["google"],
        service: "chipin",
        signup_mode: "open",
        telemetry: {
          ...telemetry,
          posthog_host: "http://eu.posthog.example/?token=x",
        },
      })
    )
    expect((await readServerInfo()).telemetry).toBeNull()
  })

  it("falls back to Google when the API cannot be reached", async () => {
    stubFetch(new Error("connection refused"))

    expect((await readServerInfo()).authProviders).toEqual(["google"])
  })

  it("gives the lookup a deadline so a stalled API cannot block a page", async () => {
    const fetchMock = stubFetch(new Error("connection refused"))

    await readServerInfo()

    const init = fetchMock.mock.calls[0]?.[1]
    expect(fetchMock.mock.calls[0]?.[0]).toMatch(/\/v1\/server$/)
    expect(init?.signal).toBeInstanceOf(AbortSignal)
  })
})
