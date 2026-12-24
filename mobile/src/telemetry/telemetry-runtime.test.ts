import type { Telemetry } from "@chipin/core/telemetry"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const uninstallExceptionHandlers = vi.hoisted(() => vi.fn())

const mock = vi.hoisted(() => ({
  bindReplayConsentScope: vi.fn(async () => undefined),
  configureTelemetry: vi.fn(),
  identifyTelemetry: vi.fn(),
  installExceptionHandlers: vi.fn(() => uninstallExceptionHandlers),
  resetTelemetryIdentity: vi.fn(),
  setReplayRecording: vi.fn(),
  stopTelemetry: vi.fn(),
}))

vi.mock("./client", () => ({
  configureTelemetry: mock.configureTelemetry,
  identifyTelemetry: mock.identifyTelemetry,
  installExceptionHandlers: mock.installExceptionHandlers,
  resetTelemetryIdentity: mock.resetTelemetryIdentity,
  setReplayRecording: mock.setReplayRecording,
  stopTelemetry: mock.stopTelemetry,
}))

vi.mock("./consent", () => ({
  bindReplayConsentScope: mock.bindReplayConsentScope,
}))

const sessionMock = vi.hoisted(() => ({
  setBeforeServerAdopt: vi.fn(),
}))

vi.mock("@/session/store", () => ({
  setBeforeServerAdopt: sessionMock.setBeforeServerAdopt,
}))

import type { ReplayConsent } from "./consent"
import {
  createTelemetryRuntime,
  type TelemetryRuntimeProps,
} from "./telemetry-runtime"

const config: Telemetry = {
  environment: "production",
  errors: true,
  events: true,
  logs: false,
  posthog_host: "https://us.i.posthog.com",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "abc123",
  replay_rate: 1,
}

const consent: ReplayConsent = {
  consented: true,
  host: config.posthog_host,
  origin: "https://chipin.example.com",
  personId: "person-1",
  token: config.posthog_token,
}

const props = (
  overrides: Partial<TelemetryRuntimeProps> = {}
): TelemetryRuntimeProps => ({
  config,
  consent,
  modalOpen: false,
  origin: "https://chipin.example.com",
  pathname: "/",
  personId: "person-1",
  signedIn: true,
  ...overrides,
})

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(Math, "random").mockReturnValue(0.5)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("telemetry runtime", () => {
  it("records on allowed routes, fails closed on unknown paths and stops on detach", () => {
    const runtime = createTelemetryRuntime()
    runtime.mount(props())

    expect(mock.installExceptionHandlers).toHaveBeenCalledTimes(1)
    expect(sessionMock.setBeforeServerAdopt).toHaveBeenCalledWith(
      mock.stopTelemetry
    )
    expect(mock.configureTelemetry).toHaveBeenCalledWith(config, {
      replayReady: true,
    })
    expect(mock.identifyTelemetry).toHaveBeenCalledWith("person-1")
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(true)

    runtime.update(props({ pathname: "/settings/profile" }))
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(false)

    runtime.update(props({ pathname: null }))
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(false)

    runtime.update(props({ pathname: "/settings" }))
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(true)

    runtime.update(props({ modalOpen: true }))
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(false)

    runtime.unmount()
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(false)
    expect(uninstallExceptionHandlers).toHaveBeenCalledTimes(1)
    expect(sessionMock.setBeforeServerAdopt).toHaveBeenLastCalledWith(null)
  })

  it("fails closed for an unknown path without a modal", () => {
    const runtime = createTelemetryRuntime()
    runtime.mount(props({ pathname: null }))

    expect(mock.configureTelemetry).toHaveBeenCalledWith(config, {
      replayReady: true,
    })
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(false)
    runtime.unmount()
  })

  it("rebinds consent and turns telemetry off when the session signs out", () => {
    const runtime = createTelemetryRuntime()
    runtime.mount(props())

    expect(mock.bindReplayConsentScope).toHaveBeenCalledWith(
      "https://chipin.example.com",
      "person-1",
      { host: config.posthog_host, token: config.posthog_token }
    )

    runtime.update(
      props({
        config: null,
        consent: null,
        personId: null,
        signedIn: false,
      })
    )

    expect(mock.configureTelemetry).toHaveBeenLastCalledWith(null)
    expect(mock.resetTelemetryIdentity).toHaveBeenCalledTimes(1)
    expect(mock.bindReplayConsentScope).toHaveBeenLastCalledWith(
      "https://chipin.example.com",
      null,
      null
    )
    expect(mock.setReplayRecording).toHaveBeenLastCalledWith(false)
    runtime.unmount()
  })

  it("does not reconfigure for a render with unchanged inputs", () => {
    const runtime = createTelemetryRuntime()
    const input = props()
    runtime.mount(input)
    const configureCalls = mock.configureTelemetry.mock.calls.length
    const recordingCalls = mock.setReplayRecording.mock.calls.length

    runtime.update(input)

    expect(mock.configureTelemetry).toHaveBeenCalledTimes(configureCalls)
    expect(mock.setReplayRecording).toHaveBeenCalledTimes(recordingCalls)
    runtime.unmount()
  })
})
