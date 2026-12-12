import type { Telemetry } from "@chipin/core/telemetry"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const sent = vi.hoisted(() => [] as unknown[][])
const readServerInfo = vi.hoisted(() => vi.fn())
const getSessionToken = vi.hoisted(() => vi.fn())

vi.mock("posthog-node", () => ({
  PostHog: class {
    captureException(...args: unknown[]) {
      sent.push(args)
    }
  },
}))
vi.mock("~/lib/server-info.server", () => ({ readServerInfo }))
vi.mock("~/lib/session.server", () => ({ getSessionToken }))

const loadServer = async () => {
  vi.resetModules()
  return import("./analytics.server")
}

const telemetry = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "production",
  errors: true,
  events: true,
  logs: false,
  posthog_host: "https://eu.posthog.example",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "abc123",
  replay_rate: 0,
  ...overrides,
})

const info = (value: unknown) => ({ telemetry: value })

beforeEach(() => {
  sent.length = 0
  readServerInfo.mockReset()
  getSessionToken.mockReset()
  getSessionToken.mockResolvedValue(null)
})

afterEach(() => vi.unstubAllGlobals())

describe("captureServerError", () => {
  it("reports nothing when telemetry is absent or errors are off", async () => {
    readServerInfo.mockResolvedValue(info(null))
    const server = await loadServer()
    await server.captureServerError(new Error("boom"), new Request("http://x/"))
    readServerInfo.mockResolvedValue(info(telemetry({ errors: false })))
    await server.captureServerError(new Error("boom"), new Request("http://x/"))
    expect(sent).toHaveLength(0)
  })

  it("sends PostHog a sanitized exception free of urls, tokens and paths", async () => {
    readServerInfo.mockResolvedValue(info(telemetry()))
    const server = await loadServer()
    const error = new Error("boom https://app.example/join/secret?token=sekret")
    error.stack =
      "Error: boom\n at go (https://x.example/app.js?token=sekret:1:1)"
    const request = new Request(
      "https://app.example/join/0d1f2e3c4b5a69788796a5b4c3d2e1f0"
    )
    await server.captureServerError(error, request)
    expect(sent).toHaveLength(1)
    const [sentError, options] = sent[0] as [
      Error,
      { distinctId: string; properties: Record<string, unknown> },
    ]
    expect(sentError.message).toBe("Error")
    expect(JSON.stringify(sentError.stack)).not.toContain("sekret")
    expect(JSON.stringify(options)).not.toContain("0d1f2e3c")
    expect(options.distinctId).toBe("chipin-web")
    expect(options.properties).toMatchObject({
      application: "chipin",
      environment: "production",
      http_method: "GET",
      platform: "web_server",
      release: "abc123",
    })
  })

  it("relays unexpected_error for OTLP only with a session", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    readServerInfo.mockResolvedValue(
      info(telemetry({ posthog_host: "", posthog_token: "", provider: "otlp" }))
    )
    const server = await loadServer()
    await server.captureServerError(new Error("boom"), new Request("http://x/"))
    expect(fetchMock).not.toHaveBeenCalled()
    getSessionToken.mockResolvedValue("session-token")
    await server.captureServerError(
      new Error("boom https://x.example/?token=sekret"),
      new Request("http://x/")
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ]
    expect(String(url)).toContain("/v1/telemetry")
    expect(new Headers(init.headers).get("authorization")).toBe(
      "Bearer session-token"
    )
    expect(String(init.body)).not.toContain("sekret")
    expect(init.signal).toBeInstanceOf(AbortSignal)
    expect(JSON.parse(String(init.body))).toEqual({
      event: "unexpected_error",
      platform: "web_server",
    })
    expect(sent).toHaveLength(0)
  })

  it("never throws when reporting fails", async () => {
    readServerInfo.mockRejectedValue(new Error("down"))
    const server = await loadServer()
    await expect(
      server.captureServerError(new Error("boom"), new Request("http://x/"))
    ).resolves.toBeUndefined()
  })
})

describe("reportServerProductEvent", () => {
  it("relays a product event with the request session", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    readServerInfo.mockResolvedValue(info(telemetry()))
    getSessionToken.mockResolvedValue("session-token")
    const server = await loadServer()
    await server.reportServerProductEvent(
      new Request("http://x/"),
      "onboarding_completed"
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(
      JSON.parse(
        String(
          (fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1]?.body
        )
      )
    ).toEqual({ event: "onboarding_completed", platform: "web_server" })
  })
})
