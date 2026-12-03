import { beforeEach, describe, expect, it, vi } from "vitest"

const instances = vi.hoisted(() => [] as Array<{ options: unknown }>)
const reset = vi.hoisted(() => vi.fn())
const identify = vi.hoisted(() => vi.fn())
const optOut = vi.hoisted(() => vi.fn())
const optIn = vi.hoisted(() => vi.fn())

vi.mock("posthog-react-native", () => ({
  default: class {
    readonly options: unknown
    readonly reset = reset
    readonly identify = identify
    readonly optOut = optOut
    readonly optIn = optIn

    constructor(_token: string, options: unknown) {
      this.options = options
      instances.push(this)
    }
  },
}))

const loadClient = async () => {
  vi.resetModules()
  return import("./client")
}

beforeEach(() => {
  instances.length = 0
  reset.mockClear()
  identify.mockClear()
  optOut.mockClear()
  optIn.mockClear()
})

describe("startAnalytics", () => {
  it("starts nothing when the server announces no analytics", async () => {
    const client = await loadClient()

    client.startAnalytics(null)
    client.identifyAnalytics("019d37b7-0001-7aaa-8aaa-000000000001")
    client.resetAnalytics()

    expect(instances).toHaveLength(0)
    expect(identify).not.toHaveBeenCalled()
    expect(reset).not.toHaveBeenCalled()
  })

  it("starts PostHog with error tracking and no session replay", async () => {
    const client = await loadClient()

    client.startAnalytics({
      host: "https://us.i.posthog.com",
      token: "phc_example",
    })

    expect(instances).toHaveLength(1)
    expect(instances[0]?.options).toEqual({
      captureAppLifecycleEvents: false,
      enableSessionReplay: false,
      errorTracking: {
        autocapture: {
          uncaughtExceptions: true,
          unhandledRejections: true,
        },
      },
      host: "https://us.i.posthog.com",
      personProfiles: "identified_only",
    })
  })

  it("stops the previous SDK when the next server has analytics off", async () => {
    const client = await loadClient()
    client.startAnalytics({
      host: "https://us.i.posthog.com",
      token: "phc_example",
    })

    client.startAnalytics(null)

    expect(instances).toHaveLength(1)
    expect(reset).toHaveBeenCalledTimes(1)
    expect(optOut).toHaveBeenCalledTimes(1)
    expect(optIn).not.toHaveBeenCalled()
  })
})
