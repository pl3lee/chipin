import { beforeEach, describe, expect, it, vi } from "vitest"

import { DELETED_ACCOUNT_NOTICE } from "@/lib/account-delete"

import type { Discovery } from "./api"

const secure = vi.hoisted(() => new Map<string, string>())
const push = vi.hoisted(() => ({ forget: vi.fn(), remove: vi.fn() }))
const sdk = vi.hoisted(() => ({
  optOut: vi.fn(async () => undefined),
  reset: vi.fn(),
  stopSessionRecording: vi.fn(async () => undefined),
}))

vi.mock("posthog-react-native", () => ({
  default: class {
    captureException = () => undefined
    identify = () => undefined
    optIn = async () => undefined
    optOut = sdk.optOut
    register = async () => undefined
    reset = sdk.reset
    startSessionRecording = async () => undefined
    stopSessionRecording = sdk.stopSessionRecording
  },
}))

vi.mock("react-native", () => ({ Platform: { OS: "android" } }))

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value)
  },
}))

vi.mock("@/notifications/push-devices", () => ({
  forgetPushDevice: push.forget,
  removePushDevice: push.remove,
}))

const load = async () => {
  vi.resetModules()
  const lifecycle = await import("./lifecycle")
  const store = await import("./store")
  const client = await import("@/telemetry/client")
  return { client, lifecycle, store }
}

const deferred = () => {
  let resolve: () => void = () => undefined
  const promise = new Promise<void>((next) => {
    resolve = next
  })
  return { promise, resolve }
}

const origin = "https://chipin.example.com"
const discovery: Discovery = {
  telemetry: null,
  authProviders: ["google"],
  service: "chipin",
  signIn: "google",
  signup: "open",
}

beforeEach(() => {
  secure.clear()
  push.forget.mockReset()
  push.remove.mockReset()
  sdk.optOut.mockClear()
  sdk.reset.mockClear()
  sdk.stopSessionRecording.mockClear()
})

describe("endSession", () => {
  it("ends in the deleted-account phase after an expired teardown that is still running", async () => {
    const { lifecycle, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    const gate = deferred()
    push.forget.mockReturnValueOnce(gate.promise)

    const expired = lifecycle.endSession("expired")
    const deleted = lifecycle.endSession("account-deleted")
    gate.resolve()
    await Promise.all([expired, deleted])

    expect(store.getSession().phase).toBe("needs-sign-in")
    expect(store.getSession().notice).toBe(DELETED_ACCOUNT_NOTICE)
    expect(store.getSession().token).toBeNull()
  })
})

describe("kept push paths", () => {
  it("lets the gate open a kept path again after the session ends expired", async () => {
    const { lifecycle, store } = await load()
    const onboarding = await import("@/lib/onboarding")
    await store.adoptServer(origin, discovery, "session-token")
    const stored = {
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      storedAt: 424242,
    }
    const input = {
      decided: false,
      done: null,
      invite: null,
      joinToken: null,
      me: { id: "person-a", needs_onboarding: false },
      origin,
      pathname: "/(tabs)",
      pushPath: stored,
      signedIn: true,
    }
    expect(onboarding.firstRunAction(input)).toEqual({
      kind: "push",
      path: stored.path,
    })
    expect(onboarding.firstRunAction(input)).toEqual({ kind: "none" })

    push.forget.mockResolvedValue(undefined)
    await lifecycle.endSession("expired")

    expect(onboarding.firstRunAction(input)).toEqual({
      kind: "push",
      path: stored.path,
    })
  })
})

describe("telemetry teardown", () => {
  it("stops telemetry exactly once per session end", async () => {
    const { client, lifecycle, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    client.configureTelemetry({
      environment: "local",
      errors: true,
      events: true,
      logs: true,
      posthog_host: "https://us.i.posthog.com",
      posthog_token: "phc_example",
      provider: "posthog",
      release: "unknown",
      replay_rate: 0,
    })
    push.forget.mockResolvedValue(undefined)

    await lifecycle.endSession("expired")

    expect(sdk.optOut).toHaveBeenCalledTimes(1)
    expect(sdk.reset).toHaveBeenCalledTimes(1)
  })
})
