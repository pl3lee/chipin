import type { Telemetry } from "@chipin/core/telemetry"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { setExceptionSink } from "./telemetry-relay"

const instance = vi.hoisted(() => {
  const requestQueue = {
    _clearFlushTimeout: vi.fn(),
    _isPaused: false,
    _queue: [{ data: "pending-a" }],
  }
  const retryQueue = {
    _isPolling: true,
    _poller: 1,
    _queue: [{ requestOptions: {} }],
  }
  return {
    _requestQueue: requestQueue,
    _retryQueue: retryQueue,
    captureException: vi.fn(),
    identify: vi.fn(),
    has_opted_out_capturing: vi.fn(() => true),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    register: vi.fn(),
    reset: vi.fn(),
    sessionRecording: { dispose: vi.fn() },
    sessionRecordingStarted: vi.fn(() => false),
    shutdown: vi.fn(),
    startSessionRecording: vi.fn(),
    stopSessionRecording: vi.fn(),
  }
})
const sdk = vi.hoisted(() => ({ init: vi.fn() }))

vi.mock("posthog-js/full/no-external", () => ({ default: sdk }))
vi.mock("./telemetry-relay", () => ({
  sendTelemetryReport: vi.fn(async () => true),
  setExceptionSink: vi.fn(),
}))

const loadClient = async () => {
  vi.resetModules()
  return import("./analytics-browser")
}

const config = (overrides: Partial<Telemetry> = {}): Telemetry => ({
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

beforeEach(() => {
  sdk.init.mockReset()
  sdk.init.mockReturnValue(instance)
  instance.identify.mockClear()
  instance.reset.mockClear()
  instance.shutdown.mockClear()
  instance.captureException.mockClear()
  instance.startSessionRecording.mockClear()
  instance.stopSessionRecording.mockClear()
  instance.sessionRecordingStarted.mockReturnValue(false)
  instance.opt_out_capturing.mockClear()
  instance.opt_in_capturing.mockClear()
  vi.mocked(setExceptionSink).mockClear()
  instance.register.mockClear()
  instance.sessionRecording.dispose.mockClear()
  instance._requestQueue._queue = [{ data: "pending-a" }]
  instance._requestQueue._isPaused = false
  instance._retryQueue._queue = [{ requestOptions: {} }]
})

describe("startBrowserTelemetry", () => {
  it("starts nothing when disabled, OTLP, or both gates are off", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(null)
    client.startBrowserTelemetry(otlp())
    client.startBrowserTelemetry(config({ errors: false, events: false }))
    client.startBrowserTelemetry(
      config({ errors: false, events: false, replay_rate: 0.5 })
    )
    expect(sdk.init).not.toHaveBeenCalled()
  })

  it("honours the events and errors gates independently", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config({ errors: false }))
    let options = sdk.init.mock.calls[0]?.[1] as Record<string, unknown>
    expect(options.capture_exceptions).toBe(false)
    client.startBrowserTelemetry(config({ events: false, errors: true }))
    options = sdk.init.mock.calls.at(-1)?.[1] as Record<string, unknown>
    expect(options.capture_exceptions).toBe(false)
  })

  it("starts PostHog locked down, recorder bundled, recording off", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    expect(sdk.init).toHaveBeenCalledWith(
      "phc_example",
      expect.objectContaining({
        advanced_disable_flags: true,
        api_host: "https://eu.posthog.example",
        autocapture: false,
        capture_dead_clicks: false,
        capture_exceptions: false,
        capture_pageleave: false,
        capture_pageview: false,
        capture_performance: false,
        disable_conversations: true,
        disable_external_dependency_loading: true,
        disable_product_tours: true,
        disable_session_recording: true,
        disable_surveys: true,
        enable_heatmaps: false,
        enable_recording_console_log: false,
        mask_all_element_attributes: true,
        mask_all_text: true,
        person_profiles: "identified_only",
        persistence: "memory",
        save_campaign_params: false,
        save_referrer: false,
        session_recording: expect.objectContaining({
          maskAllInputs: true,
          recordBody: false,
          recordHeaders: false,
        }),
      }),
      expect.any(String)
    )
    const options = sdk.init.mock.calls[0]?.[1] as {
      session_recording?: Record<string, unknown>
    }
    expect(options.session_recording?.captureCanvas).toEqual({
      recordCanvas: false,
    })
    client.identifyBrowserTelemetry("019d37b7-0001-7aaa-8aaa-000000000001")
    expect(instance.identify).toHaveBeenCalledWith(
      "019d37b7-0001-7aaa-8aaa-000000000001"
    )
  })

  it("deep-scrubs nested exception fields in before_send", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    const options = sdk.init.mock.calls[0]?.[1] as {
      before_send: (event: never) => { properties?: Record<string, unknown> }
    }
    const event = {
      event: "$exception",
      properties: {
        $current_url: "https://app.example/join/x?token=sekret",
        $exception_message: "boom https://app.example/?token=sekret",
        $exception_stacktrace: {
          frames: [
            {
              filename: "https://x.example/app.js?token=sekret",
              function: "go",
            },
          ],
        },
        $exception_type: "TypeError",
        $pathname: "/join/0d1f2e3c",
        nested_secret: "sekret",
        token: "phc_wrong",
      },
    }
    const out = options.before_send(event as never)
    const text = JSON.stringify(out)
    expect(text).not.toContain("sekret")
    expect(text).not.toContain("https://")
    expect(out.properties?.$exception_type).toBe("TypeError")
    expect(out.properties?.application).toBe("chipin")
    expect(out.properties?.token).toBe("phc_example")
  })

  it("keeps array snapshot data only on $snapshot and redacts its metadata", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    const options = sdk.init.mock.calls[0]?.[1] as {
      before_send: (
        event: never
      ) => { event: string; properties?: Record<string, unknown> } | null
      get_current_url: () => string
    }
    expect(options.get_current_url()).toBe("https://chipin.invalid/redacted")
    const snapshot = options.before_send({
      event: "$snapshot",
      properties: {
        $snapshot_data: [
          {
            data: { href: "https://x/?token=sekret", title: "canary-title" },
            type: 4,
          },
          { type: 2 },
        ],
      },
    } as never)
    const data = snapshot?.properties?.$snapshot_data as Array<
      Record<string, unknown>
    >
    expect(Array.isArray(data)).toBe(true)
    expect(data?.[0]?.data).toEqual({
      href: "https://chipin.invalid/redacted",
      title: "redacted",
    })
    expect(snapshot?.properties?.token).toBe("phc_example")
    const other = options.before_send({
      event: "$exception",
      properties: { $snapshot_data: [1, 2] },
    } as never)
    expect(other?.properties?.$snapshot_data).toBeUndefined()
    expect(
      options.before_send({
        event: "$snapshot",
        properties: { $snapshot_data: { nope: true } },
      } as never)
    ).toBeNull()
    expect(
      options.before_send({ event: "$opt_in", properties: {} } as never)
    ).toBeNull()
    expect(
      options.before_send({ event: "$opt_out", properties: {} } as never)
    ).toBeNull()
    const recording = options as unknown as {
      session_recording?: {
        maskCapturedNetworkRequestFn?: (
          data: Record<string, unknown>
        ) => unknown
      }
    }
    const initOptions = sdk.init.mock.calls[0]?.[1] as {
      session_recording?: {
        maskCapturedNetworkRequestFn?: (
          data: Record<string, unknown>
        ) => unknown
      }
    }
    void recording
    const maskFn = initOptions.session_recording?.maskCapturedNetworkRequestFn
    expect(maskFn?.({ name: "https://x.example/join/secret" })).toEqual({
      name: "https://chipin.invalid/redacted",
    })
    expect(
      maskFn?.({ method: "GET", name: "https://x.example/v1/me", status: 200 })
    ).toBeNull()
  })

  it("startBrowserTelemetry discards a running client for a logs-only config", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    expect(sdk.init).toHaveBeenCalledTimes(1)
    client.startBrowserTelemetry(
      config({ errors: false, events: false, logs: true })
    )
    expect(instance.opt_out_capturing).toHaveBeenCalled()
    expect(instance.shutdown).not.toHaveBeenCalled()
    client.captureBrowserError(new Error("dropped"))
    expect(instance.captureException).not.toHaveBeenCalled()
    client.identifyBrowserTelemetry("019d37b7-0001-7aaa-8aaa-000000000001")
    expect(instance.identify).not.toHaveBeenCalled()
  })

  it("stops and discards the client on a server change", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    client.startBrowserTelemetry(config({ posthog_token: "phc_other" }))
    expect(instance.opt_out_capturing).toHaveBeenCalled()
    expect(instance.opt_in_capturing).toHaveBeenCalledWith({
      captureEventName: false,
    })
    expect(instance.sessionRecording.dispose).toHaveBeenCalledWith({
      discardBufferedEvents: true,
    })
    expect(instance._requestQueue._queue).toEqual([])
    expect(instance._retryQueue._queue).toEqual([])
    expect(instance.shutdown).not.toHaveBeenCalled()
    expect(instance.reset).not.toHaveBeenCalled()
    expect(sdk.init).toHaveBeenCalledTimes(2)
    client.startBrowserTelemetry(null)
    client.identifyBrowserTelemetry("019d37b7-0001-7aaa-8aaa-000000000001")
    expect(instance.identify).not.toHaveBeenCalled()
  })
})

describe("resetBrowserTelemetry", () => {
  it("discards the stale client and restarts an anonymous one for the same config", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    client.resetBrowserTelemetry()
    expect(instance.opt_out_capturing).toHaveBeenCalled()
    expect(instance.shutdown).not.toHaveBeenCalled()
    expect(sdk.init).toHaveBeenCalledTimes(2)
    client.captureBrowserError(new TypeError("after reset"))
    expect(instance.captureException).toHaveBeenCalledTimes(1)
    client.identifyBrowserTelemetry("019d37b7-0001-7aaa-8aaa-000000000001")
    expect(instance.identify).toHaveBeenCalledWith(
      "019d37b7-0001-7aaa-8aaa-000000000001"
    )
  })

  it("ignores a reset owned by a replaced config", async () => {
    const client = await loadClient()
    const a = config()
    const replayOnly = config({
      errors: false,
      events: false,
      replay_rate: 0.5,
    })
    client.startBrowserTelemetry(a)
    client.setSessionReplayForConfig(replayOnly, true)
    expect(sdk.init).toHaveBeenCalledTimes(2)
    instance.opt_out_capturing.mockClear()
    client.resetBrowserTelemetry(a)
    expect(instance.opt_out_capturing).not.toHaveBeenCalled()
    expect(sdk.init).toHaveBeenCalledTimes(2)
  })

  it("does not restart a replay-only client on reset", async () => {
    const client = await loadClient()
    const replayOnly = config({
      errors: false,
      events: false,
      replay_rate: 0.5,
    })
    client.setSessionReplayForConfig(replayOnly, true)
    expect(sdk.init).toHaveBeenCalledTimes(1)
    client.resetBrowserTelemetry()
    expect(sdk.init).toHaveBeenCalledTimes(1)
    client.captureBrowserError(new Error("dropped"))
    expect(instance.captureException).not.toHaveBeenCalled()
  })
})

describe("retainClientFor", () => {
  it("discards a client started for another config with no flush", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    const replayOnly = config({
      errors: false,
      events: false,
      replay_rate: 0.5,
    })
    client.retainClientFor(replayOnly)
    expect(instance.opt_out_capturing).toHaveBeenCalled()
    expect(instance.shutdown).not.toHaveBeenCalled()
    expect(instance.reset).not.toHaveBeenCalled()
    expect(instance._requestQueue._queue).toEqual([])
    expect(instance._retryQueue._queue).toEqual([])
    expect(vi.mocked(setExceptionSink).mock.calls.at(-1)).toEqual([null])
    client.captureBrowserError(new Error("dropped"))
    expect(instance.captureException).not.toHaveBeenCalled()
  })

  it("keeps a client whose key matches the replay-only config", async () => {
    const client = await loadClient()
    const replayOnly = config({
      errors: false,
      events: false,
      replay_rate: 0.5,
    })
    client.setSessionReplayForConfig(replayOnly, true)
    expect(sdk.init).toHaveBeenCalledTimes(1)
    client.retainClientFor(replayOnly)
    expect(instance.opt_out_capturing).not.toHaveBeenCalled()
    expect(sdk.init).toHaveBeenCalledTimes(1)
  })
})

describe("captureBrowserError", () => {
  it("sends a sanitized exception to PostHog without message or urls", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config())
    const error = new TypeError("boom https://app.example/?token=sekret")
    error.stack =
      "TypeError: boom\n at go (https://x.example/app.js?token=sekret:1:1)"
    client.captureBrowserError(error)
    expect(instance.captureException).toHaveBeenCalledTimes(1)
    const [sent, props] = instance.captureException.mock.calls[0] as [
      Error,
      Record<string, unknown>,
    ]
    expect(sent.name).toBe("TypeError")
    expect(sent.message).toBe("TypeError")
    expect(JSON.stringify(sent.stack)).not.toContain("sekret")
    expect(props).toMatchObject({
      application: "chipin",
      environment: "production",
      platform: "web",
      release: "abc123",
    })
  })

  it("does nothing when errors are off", async () => {
    const client = await loadClient()
    client.startBrowserTelemetry(config({ errors: false }))
    client.captureBrowserError(new Error("boom"))
    expect(instance.captureException).not.toHaveBeenCalled()
  })
})

describe("setSessionReplay", () => {
  it("starts and stops recording only on a started client", async () => {
    const client = await loadClient()
    client.setSessionReplay(true)
    expect(instance.startSessionRecording).not.toHaveBeenCalled()
    client.startBrowserTelemetry(config({ replay_rate: 0.5 }))
    client.setSessionReplay(true)
    expect(instance.register).toHaveBeenCalledWith({
      $session_recording_remote_config: expect.objectContaining({
        enabled: true,
      }),
    })
    expect(instance.startSessionRecording).toHaveBeenCalled()
    client.setSessionReplay(false)
    expect(instance.stopSessionRecording).toHaveBeenCalled()
  })

  it("starts a replay-only client only when asked, and stops it on revoke", async () => {
    const client = await loadClient()
    const replayOnly = config({
      errors: false,
      events: false,
      replay_rate: 0.5,
    })
    client.setSessionReplayForConfig(replayOnly, true)
    expect(sdk.init).toHaveBeenCalledTimes(1)
    expect(instance.startSessionRecording).toHaveBeenCalled()
    client.setSessionReplayForConfig(replayOnly, false)
    expect(instance.opt_out_capturing).toHaveBeenCalled()
    expect(instance.shutdown).not.toHaveBeenCalled()
    expect(instance.reset).not.toHaveBeenCalled()
  })
})
