import type { Telemetry } from "@chipin/core/telemetry"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  createStartOnce,
  sendTelemetryReport,
  setCurrentTelemetry,
} from "./telemetry-relay"

const posthog = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "production",
  errors: true,
  events: true,
  logs: true,
  posthog_host: "https://eu.posthog.example",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "abc123",
  replay_rate: 0,
  ...overrides,
})

const otlp = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "production",
  errors: true,
  events: true,
  logs: false,
  posthog_host: "",
  posthog_token: "",
  provider: "otlp",
  release: "abc123",
  replay_rate: 0,
  ...overrides,
})

let fetchMock: ReturnType<typeof vi.fn>

beforeEach(() => {
  fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal("fetch", fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
  setCurrentTelemetry(null)
})

describe("sendTelemetryReport", () => {
  it("sends nothing when disabled or the gate is off", async () => {
    expect(await sendTelemetryReport(null, "web", "api_failed")).toBe(false)
    expect(
      await sendTelemetryReport(posthog({ logs: false }), "web", "api_failed")
    ).toBe(false)
    expect(
      await sendTelemetryReport(
        posthog({ events: false }),
        "web",
        "settle_up_started"
      )
    ).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("posts a bounded report to the same-origin relay with the session", async () => {
    const ok = await sendTelemetryReport(posthog(), "web", "api_failed", {
      duration_ms: 42,
      request_id: "019D37B7-0001-7AAA-8AAA-000000000001",
      status: 500,
    })
    expect(ok).toBe(true)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("/v1/telemetry")
    expect(init.method).toBe("POST")
    expect(init.credentials).toBe("include")
    expect(JSON.parse(String(init.body))).toEqual({
      duration_ms: 42,
      event: "api_failed",
      platform: "web",
      request_id: "019d37b7-0001-7aaa-8aaa-000000000001",
      status: 500,
    })
  })

  it("routes unexpected_error only for OTLP errors", async () => {
    expect(
      await sendTelemetryReport(posthog(), "web", "unexpected_error")
    ).toBe(false)
    expect(await sendTelemetryReport(otlp(), "web", "unexpected_error")).toBe(
      true
    )
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("never throws when the relay fails", async () => {
    fetchMock.mockRejectedValue(new Error("down"))
    await expect(
      sendTelemetryReport(posthog(), "web", "api_failed")
    ).resolves.toBe(false)
  })

  it("drops invalid details instead of sending them", async () => {
    expect(
      await sendTelemetryReport(posthog(), "web", "api_failed", {
        request_id: "https://x.example/?token=sekret",
        status: 9999,
      } as never)
    ).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })
})

describe("createStartOnce", () => {
  it("reports a start exactly once until reset", () => {
    const once = createStartOnce()
    expect(once()).toBe(true)
    expect(once()).toBe(false)
    once.reset()
    expect(once()).toBe(true)
  })
})
