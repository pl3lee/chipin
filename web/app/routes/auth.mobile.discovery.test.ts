import { afterEach, describe, expect, it, vi } from "vitest"

const readServerInfo = vi.hoisted(() => vi.fn())
vi.mock("~/lib/server-info.server", () => ({ readServerInfo }))

const loadDiscovery = async () => {
  vi.resetModules()
  return import("./auth.mobile.discovery")
}

afterEach(() => vi.unstubAllGlobals())

describe("mobile discovery telemetry", () => {
  it("forwards validated telemetry verbatim and keeps legacy analytics", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ mode: "open" }), { status: 200 })
      )
    )
    readServerInfo.mockResolvedValue({
      analytics: {
        posthogHost: "https://eu.posthog.example",
        posthogToken: "phc_legacy",
      },
      authProviders: ["google"],
      telemetry: {
        environment: "production",
        errors: true,
        events: true,
        logs: true,
        posthog_host: "https://eu.posthog.example",
        posthog_token: "phc_example",
        provider: "posthog",
        release: "abc123",
        replay_rate: 0.25,
      },
    })
    const { loader } = await loadDiscovery()
    const response = await loader()
    const body = (await response.json()) as Record<string, unknown>
    expect(body.telemetry).toEqual({
      environment: "production",
      errors: true,
      events: true,
      logs: true,
      posthog_host: "https://eu.posthog.example",
      posthog_token: "phc_example",
      provider: "posthog",
      release: "abc123",
      replay_rate: 0.25,
    })
    expect(body.analytics).toEqual({
      host: "https://eu.posthog.example",
      token: "phc_legacy",
    })
    expect(response.headers.get("cache-control")).toBe("no-store")
  })

  it("forwards null telemetry when discovery failed closed", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 404 }))
    )
    readServerInfo.mockResolvedValue({
      analytics: null,
      authProviders: ["google"],
      telemetry: null,
    })
    const { loader } = await loadDiscovery()
    const body = (await (await loader()).json()) as Record<string, unknown>
    expect(body.telemetry).toBeNull()
    expect(body.analytics).toBeNull()
  })
})
