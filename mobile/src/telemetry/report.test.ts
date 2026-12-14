import { beforeEach, describe, expect, it, vi } from "vitest"

const state = vi.hoisted(() => ({
  epoch: 0,
  origin: "https://chipin.example.com" as string | null,
  telemetry: null as unknown,
  token: "session-token" as string | null,
}))

vi.mock("react-native", () => ({ Platform: { OS: "android" } }))

vi.mock("@/session/store", () => ({
  getServerEpoch: () => state.epoch,
  getSession: () => ({
    origin: state.origin,
    telemetry: state.telemetry,
    token: state.token,
  }),
}))

const posthog = {
  environment: "local",
  errors: true,
  events: true,
  logs: true,
  posthog_host: "https://us.i.posthog.com",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "unknown",
  replay_rate: 0,
}

const load = async () => {
  vi.resetModules()
  return import("./report")
}

const bodies = (fetchMock: ReturnType<typeof vi.fn>) =>
  fetchMock.mock.calls.map((call) =>
    JSON.parse(String((call[1] as RequestInit).body))
  )

describe("sendTelemetryReport", () => {
  let fetchMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    state.epoch = 0
    state.origin = "https://chipin.example.com"
    state.telemetry = posthog
    state.token = "session-token"
    fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    vi.unstubAllGlobals()
    vi.stubGlobal("fetch", fetchMock)
  })

  it("sends the validated report to the active origin with the captured token", async () => {
    const report = await load()
    const snapshot = report.captureTelemetrySnapshot()
    if (snapshot === null) {
      throw new Error("expected a snapshot")
    }
    await report.sendTelemetryReport(snapshot, "api_failed", {
      duration_ms: 1500,
      status: 503,
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(url).toBe("https://chipin.example.com/v1/telemetry")
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer session-token"
    )
    expect(bodies(fetchMock)).toEqual([
      {
        duration_ms: 1500,
        event: "api_failed",
        platform: "android",
        status: 503,
      },
    ])
  })

  it("drops the report when no telemetry is configured", async () => {
    state.telemetry = null
    const report = await load()
    expect(report.captureTelemetrySnapshot()).toBeNull()
    await report.reportTelemetry("api_failed")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("drops a snapshot taken before a server switch", async () => {
    const report = await load()
    const snapshot = report.captureTelemetrySnapshot()
    if (snapshot === null) {
      throw new Error("expected a snapshot")
    }
    state.epoch += 1
    state.origin = "https://other.example.com"
    await report.sendTelemetryReport(snapshot, "api_failed")
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("honors independent gates from the shared builder", async () => {
    state.telemetry = { ...posthog, logs: false }
    const report = await load()
    await report.reportTelemetry("network_failed")
    expect(fetchMock).not.toHaveBeenCalled()
    await report.reportTelemetry("onboarding_completed")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("swallows transport failure", async () => {
    fetchMock.mockRejectedValue(new Error("offline https://secret.example"))
    const report = await load()
    await expect(report.reportTelemetry("api_failed")).resolves.toBeUndefined()
  })

  it("sends unexpected_error only for OTLP errors", async () => {
    const report = await load()
    await report.reportTelemetry("unexpected_error")
    expect(fetchMock).not.toHaveBeenCalled()
    state.telemetry = {
      ...posthog,
      posthog_host: "",
      posthog_token: "",
      provider: "otlp",
    }
    await report.reportTelemetry("unexpected_error")
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("reportOnce sends a product event exactly once per key", async () => {
    const report = await load()
    expect(
      await report.reportOnce("origin\u0000person", "onboarding_completed")
    ).toBe(true)
    expect(
      await report.reportOnce("origin\u0000person", "onboarding_completed")
    ).toBe(true)
    expect(
      await report.reportOnce("origin\u0000other", "onboarding_completed")
    ).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})

describe("invalidateReports", () => {
  it("drops snapshots taken before invalidation and accepts fresh ones", async () => {
    state.epoch = 0
    state.origin = "https://chipin.example.com"
    state.telemetry = posthog
    state.token = "session-token"
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    const report = await load()
    const stale = report.captureTelemetrySnapshot()
    if (stale === null) {
      throw new Error("expected a snapshot")
    }
    report.invalidateReports()
    await report.sendTelemetryReport(stale, "api_failed")
    expect(fetchMock).not.toHaveBeenCalled()

    const fresh = report.captureTelemetrySnapshot()
    if (fresh === null) {
      throw new Error("expected a snapshot")
    }
    await report.sendTelemetryReport(fresh, "api_failed")
    expect(fetchMock).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
