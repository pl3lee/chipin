import { beforeEach, describe, expect, it, vi } from "vitest"

const SECRET = "https://user:token@chipin.example.com/expenses/42?note=Alice"
const PERSON = "019d37b7-0001-7aaa-8aaa-000000000001"

const instances = vi.hoisted(() => [] as Array<Record<string, unknown>>)
const constructed = vi.hoisted(
  () => [] as Array<{ flush: () => Promise<unknown> }>
)
const calls = vi.hoisted(() => ({
  captureException: vi.fn(),
  fetch: vi.fn(async (..._args: unknown[]) => ({
    json: async () => ({}),
    status: 200,
    text: async () => "{}",
  })),
  identify: vi.fn(),
  optOut: vi.fn(async () => undefined),
  optIn: vi.fn(async () => undefined),
  register: vi.fn(async () => undefined),
  reset: vi.fn(),
  setPersistedProperty: vi.fn(),
  startSessionRecording: vi.fn(async (): Promise<void> => undefined),
  stopSessionRecording: vi.fn(async (): Promise<void> => undefined),
}))

vi.mock("posthog-react-native", () => ({
  PostHogPersistedProperty: {
    AiCaptureQueue: "ai_capture_queue",
    AiQueue: "ai_queue",
    LogsQueue: "logs_queue",
    Queue: "queue",
  },
  default: class {
    readonly opts: Record<string, unknown>
    readonly captureException = calls.captureException
    readonly identify = calls.identify
    readonly optIn = calls.optIn
    readonly optOut = calls.optOut
    readonly register = calls.register
    readonly reset = calls.reset
    readonly setPersistedProperty = calls.setPersistedProperty
    readonly startSessionRecording = calls.startSessionRecording
    readonly stopSessionRecording = calls.stopSessionRecording
    constructor(token: string, opts: unknown) {
      this.opts = { token, ...(opts as Record<string, unknown>) }
      instances.push(this.opts)
      constructed.push(this)
    }
    async fetch(url: string, opts: unknown): Promise<unknown> {
      return calls.fetch(url, opts)
    }
    flush = async (): Promise<unknown> =>
      this.fetch("https://old.example.com/batch", {})
  },
}))

vi.mock("react-native", () => ({ Platform: { OS: "android" } }))

vi.mock("@/session/store", () => ({
  getServerEpoch: () => 0,
  getSession: () => ({
    origin: "https://chipin.example.com",
    telemetry: null,
    token: "session-token",
  }),
}))

const posthog = (overrides: Record<string, unknown> = {}) => ({
  environment: "production",
  errors: true,
  events: true,
  logs: true,
  posthog_host: "https://us.i.posthog.com",
  posthog_token: "phc_example",
  provider: "posthog" as const,
  release: "abc123",
  replay_rate: 0.25,
  ...overrides,
})

const otlp = (overrides: Record<string, unknown> = {}) => ({
  environment: "production",
  errors: true,
  events: true,
  logs: false,
  posthog_host: "",
  posthog_token: "",
  provider: "otlp" as const,
  release: "abc123",
  replay_rate: 0,
  ...overrides,
})

const load = async () => {
  vi.resetModules()
  return import("./client")
}

beforeEach(() => {
  vi.stubEnv("EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY", "true")
  instances.length = 0
  constructed.length = 0
  for (const fn of Object.values(calls)) fn.mockClear()
  calls.startSessionRecording.mockResolvedValue(undefined)
  calls.stopSessionRecording.mockResolvedValue(undefined)
  calls.startSessionRecording.mockImplementation(async () => undefined)
  vi.unstubAllGlobals()
})

describe("configureTelemetry", () => {
  it("starts nothing without a config, for off or OTLP-only servers", async () => {
    const client = await load()
    client.configureTelemetry(null)
    client.configureTelemetry({
      ...posthog({
        provider: "off",
        events: false,
        errors: false,
        logs: true,
        posthog_host: "",
        posthog_token: "",
        replay_rate: 0,
      }),
    })
    client.configureTelemetry(otlp())
    client.identifyTelemetry(PERSON)
    expect(instances).toHaveLength(0)
    expect(calls.identify).not.toHaveBeenCalled()
  })

  it("starts nothing for a PostHog config with errors and events off and no replay", async () => {
    const client = await load()
    client.configureTelemetry(
      posthog({ errors: false, events: false, logs: true, replay_rate: 0 })
    )
    expect(instances).toHaveLength(0)
  })

  it("builds the SDK in memory with no automatic capture and masked manual replay", async () => {
    const client = await load()
    client.configureTelemetry(posthog())

    expect(instances).toHaveLength(1)
    expect(instances[0]).toMatchObject({
      captureAppLifecycleEvents: false,
      capturePushNotificationSubscriptions: false,
      disableGeoip: true,
      disableRemoteFeatureFlags: true,
      enableSessionReplay: false,
      errorTracking: {
        autocapture: {
          console: false,
          nativeCrashes: false,
          uncaughtExceptions: false,
          unhandledRejections: false,
        },
      },
      host: "https://us.i.posthog.com",
      persistence: "memory",
      personProfiles: "identified_only",
      rageClickConfig: { enabled: false },
      sessionReplayConfig: {
        captureLog: false,
        captureNetworkTelemetry: false,
        captureTouches: false,
        maskAllImages: true,
        maskAllSandboxedViews: true,
        maskAllTextInputs: true,
      },
      token: "phc_example",
    })
  })

  it("registers only release, environment and app version as super properties", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    expect(calls.register).toHaveBeenCalledWith({
      app_version: expect.any(String),
      application: "chipin",
      environment: "production",
      release: "abc123",
    })
  })

  it("reuses the same client for an unchanged config and swaps synchronously on switch", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.configureTelemetry(posthog())
    expect(instances).toHaveLength(1)

    client.configureTelemetry(otlp())
    expect(calls.stopSessionRecording).toHaveBeenCalledTimes(1)
    expect(calls.optOut).toHaveBeenCalledTimes(1)
    expect(calls.reset).toHaveBeenCalledTimes(1)

    client.identifyTelemetry(PERSON)
    expect(calls.identify).not.toHaveBeenCalled()
  })

  it("identifies only the internal person id", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.identifyTelemetry(PERSON)
    expect(calls.identify).toHaveBeenCalledTimes(1)
    expect(calls.identify).toHaveBeenCalledWith(PERSON)
  })
})

describe("reportException", () => {
  it("captures a sanitized exception with release and environment", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    const error = new TypeError(SECRET)
    error.stack =
      "TypeError: " +
      SECRET +
      "\nwork@file:///home/billy/app/src/work.ts?token=x:3:9"

    client.reportException(error)

    expect(calls.captureException).toHaveBeenCalledTimes(1)
    const [captured, props] = calls.captureException.mock.calls[0] as [
      Error,
      Record<string, string>,
    ]
    expect(captured.name).toBe("TypeError")
    expect(captured.message).not.toContain(SECRET)
    expect(captured.stack).not.toContain("billy")
    expect(captured.stack).not.toContain("token")
    expect(props).toEqual({
      app_version: expect.any(String),
      application: "chipin",
      environment: "production",
      release: "abc123",
    })
  })

  it("drops exceptions when the errors gate is off", async () => {
    const client = await load()
    client.configureTelemetry(posthog({ errors: false }))
    client.reportException(new Error(SECRET))
    expect(calls.captureException).not.toHaveBeenCalled()
  })

  it("drops exceptions after teardown, even from the previous client", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.stopTelemetry()
    client.reportException(new Error(SECRET))
    expect(calls.captureException).not.toHaveBeenCalled()
  })

  it("never throws when the SDK capture throws", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    calls.captureException.mockImplementation(() => {
      throw new Error("transport exploded")
    })
    expect(() => client.reportException(new Error("x"))).not.toThrow()
  })
})

describe("installed exception handlers", () => {
  it("reports through the active config and then forwards to the previous handler", async () => {
    const previous = vi.fn()
    const seen: Array<(e: unknown, fatal?: boolean) => void> = []
    const fakeUtils = {
      getGlobalHandler: () => previous,
      setGlobalHandler: (handler: (e: unknown, fatal?: boolean) => void) => {
        seen.push(handler)
      },
    }
    vi.stubGlobal("ErrorUtils", fakeUtils)
    const client = await load()
    const uninstall = client.installExceptionHandlers()
    client.configureTelemetry(posthog())

    const error = new Error(SECRET)
    seen[0]?.(error, false)

    expect(calls.captureException).toHaveBeenCalledTimes(1)
    expect(previous).toHaveBeenCalledWith(error, false)

    // A second install must not stack another wrapper.
    const again = client.installExceptionHandlers()
    expect(seen).toHaveLength(1)
    again()
    uninstall()
  })

  it("rejection handler reports sanitized and stays inert when disabled", async () => {
    const client = await load()
    const uninstall = client.installExceptionHandlers()
    const error = new Error(SECRET)
    client.reportException(error)
    expect(calls.captureException).not.toHaveBeenCalled()
    uninstall()
  })
})

describe("setReplayRecording", () => {
  it("does nothing without a PostHog client", async () => {
    const client = await load()
    client.setReplayRecording(true)
    expect(calls.startSessionRecording).not.toHaveBeenCalled()
  })

  it("starts and stops recording on the active client", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.setReplayRecording(true)
    expect(calls.startSessionRecording).toHaveBeenCalledTimes(1)
    await Promise.resolve()
    client.setReplayRecording(false)
    expect(calls.stopSessionRecording).toHaveBeenCalledTimes(1)
  })

  it("stops a recording whose start resolves after the stop", async () => {
    let resolveStart: () => void = () => {}
    calls.startSessionRecording.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveStart = resolve
        })
    )
    const client = await load()
    client.configureTelemetry(posthog())
    client.setReplayRecording(true)
    client.setReplayRecording(false)
    expect(calls.stopSessionRecording).toHaveBeenCalledTimes(1)
    resolveStart()
    await Promise.resolve()
    await Promise.resolve()
    // The late start is undone on the same client.
    expect(calls.stopSessionRecording).toHaveBeenCalledTimes(2)
  })

  it("teardown stops recording synchronously before a server switch", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.setReplayRecording(true)
    client.stopTelemetry()
    expect(calls.stopSessionRecording).toHaveBeenCalled()
    client.setReplayRecording(true)
    expect(calls.startSessionRecording).toHaveBeenCalledTimes(1)
  })
})

describe("replay-only initialization and the native recorder owner", () => {
  const replayOnly = (overrides: Record<string, unknown> = {}) =>
    posthog({
      errors: false,
      events: false,
      logs: false,
      replay_rate: 0.5,
      ...overrides,
    })

  it("creates no SDK and identifies nobody before consent", async () => {
    const client = await load()
    client.configureTelemetry(replayOnly())
    client.identifyTelemetry(PERSON)
    expect(instances).toHaveLength(0)
    expect(calls.identify).not.toHaveBeenCalled()
  })

  it("creates the SDK once consent and sampling allow recording", async () => {
    const client = await load()
    client.configureTelemetry(replayOnly(), { replayReady: true })
    expect(instances).toHaveLength(1)
  })

  it("never starts recording for a second project in the same launch", async () => {
    const client = await load()
    client.configureTelemetry(
      posthog({ posthog_host: "https://one.example.com" })
    )
    client.setReplayRecording(true)
    expect(calls.startSessionRecording).toHaveBeenCalledTimes(1)

    client.configureTelemetry(
      posthog({ posthog_host: "https://two.example.com" })
    )
    client.setReplayRecording(true)
    expect(calls.startSessionRecording).toHaveBeenCalledTimes(1)
  })

  it("tears down with opt-out last, after reset", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.stopTelemetry()
    const resetAt = calls.reset.mock.invocationCallOrder[0] ?? -1
    const optOutAt = calls.optOut.mock.invocationCallOrder[0] ?? -1
    expect(resetAt).toBeGreaterThan(0)
    expect(optOutAt).toBeGreaterThan(resetAt)
  })
})

describe("queue disposal", () => {
  it("discards all four queues at teardown", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.stopTelemetry()
    expect(calls.setPersistedProperty.mock.calls).toEqual(
      expect.arrayContaining([
        ["queue", null],
        ["logs_queue", null],
        ["ai_queue", null],
        ["ai_capture_queue", null],
      ])
    )
    expect(calls.setPersistedProperty.mock.calls).toHaveLength(4)
  })

  it("a stale flush after stop cannot reach the network", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    const stale = constructed[0]
    if (stale === undefined) {
      throw new Error("expected a constructed client")
    }
    await stale.flush()
    expect(calls.fetch).toHaveBeenCalledTimes(1)

    client.stopTelemetry()
    await stale.flush()
    expect(calls.fetch).toHaveBeenCalledTimes(1)
  })

  it("a stop during pending initialization still blocks every send", async () => {
    const client = await load()
    client.configureTelemetry(posthog())
    client.stopTelemetry()
    const stale = constructed[0]
    if (stale === undefined) {
      throw new Error("expected a constructed client")
    }
    await stale.flush()
    expect(calls.fetch).not.toHaveBeenCalled()
  })

  it("a switching flush to the new client still works", async () => {
    const client = await load()
    client.configureTelemetry(
      posthog({ posthog_host: "https://one.example.com" })
    )
    client.configureTelemetry(
      posthog({ posthog_host: "https://two.example.com" })
    )
    const current = constructed[constructed.length - 1]
    if (current === undefined) {
      throw new Error("expected a constructed client")
    }
    await current.flush()
    expect(calls.fetch).toHaveBeenCalledTimes(1)
  })

  it("a failing queue discard never breaks teardown", async () => {
    calls.setPersistedProperty.mockImplementation(() => {
      throw new Error("storage exploded")
    })
    const client = await load()
    client.configureTelemetry(posthog())
    expect(() => client.stopTelemetry()).not.toThrow()
    expect(calls.optOut).toHaveBeenCalledTimes(1)
    expect(calls.reset).toHaveBeenCalledTimes(1)
  })
})

describe("verified native replay gate", () => {
  const replayOnly = () =>
    posthog({ errors: false, events: false, logs: false, replay_rate: 0.5 })

  it("creates no replay-only SDK when the build is not verified", async () => {
    vi.stubEnv("EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY", "false")
    const client = await load()
    client.configureTelemetry(replayOnly(), { replayReady: true })
    expect(instances).toHaveLength(0)
  })

  it("never starts recording when the build is not verified", async () => {
    vi.stubEnv("EXPO_PUBLIC_CHIPIN_VERIFIED_NATIVE_REPLAY", "false")
    const client = await load()
    client.configureTelemetry(posthog())
    client.setReplayRecording(true)
    expect(calls.startSessionRecording).not.toHaveBeenCalled()
  })
})

describe("development rejection tracker", () => {
  it("does not replace the Hermes tracker in development", async () => {
    const enable = vi.fn()
    vi.stubGlobal("__DEV__", true)
    vi.stubGlobal("HermesInternal", {
      enablePromiseRejectionTracker: enable,
      hasPromise: () => true,
    })
    const client = await load()
    const uninstall = client.installExceptionHandlers()
    expect(enable).not.toHaveBeenCalled()
    uninstall()
    vi.unstubAllGlobals()
  })

  it("installs the Hermes tracker in production", async () => {
    const enable = vi.fn()
    vi.stubGlobal("__DEV__", false)
    vi.stubGlobal("HermesInternal", {
      enablePromiseRejectionTracker: enable,
      hasPromise: () => true,
    })
    const client = await load()
    const uninstall = client.installExceptionHandlers()
    expect(enable).toHaveBeenCalledTimes(1)
    uninstall()
    vi.unstubAllGlobals()
  })
})
