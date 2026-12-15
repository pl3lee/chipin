import { beforeEach, describe, expect, it, vi } from "vitest"

import { ServerCheckError } from "@/lib/server-check"
import { USE_HTTPS_MESSAGE } from "@/lib/server-url"
import type { Discovery } from "./api"

const secure = vi.hoisted(() => new Map<string, string>())
const runtime = vi.hoisted(() => ({ release: false }))
const checkServer = vi.hoisted(() => vi.fn())
const discoverServer = vi.hoisted(() => vi.fn())
const removePushDevice = vi.hoisted(() => vi.fn())
const requestLogout = vi.hoisted(() => vi.fn())
const fetchLocalBypassToken = vi.hoisted(() => vi.fn())

vi.mock("posthog-react-native", () => ({
  default: class {
    captureException = () => undefined
    identify = () => undefined
    optIn = async () => undefined
    optOut = async () => undefined
    register = async () => undefined
    reset = () => undefined
    startSessionRecording = async () => undefined
    stopSessionRecording = async () => undefined
  },
}))

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value)
  },
}))

vi.mock("expo-apple-authentication", () => ({}))
vi.mock("expo-linking", () => ({
  createURL: (path: string) => `chipin://${path}`,
  parse: () => ({ queryParams: {} }),
}))
vi.mock("expo-web-browser", () => ({
  openAuthSessionAsync: async () => ({ type: "cancel" }),
}))
vi.mock("react-native", () => ({ Platform: { OS: "android" } }))

vi.mock("@/lib/runtime-config", () => ({
  defaultServerUrl: null,
  get isReleaseBuild() {
    return runtime.release
  },
}))

vi.mock("@/notifications/push-devices", () => ({ removePushDevice }))

vi.mock("@/lib/server-check", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/server-check")>()),
  checkServer,
}))

vi.mock("./pkce", () => ({
  createNonce: async () => ({ hashed: "hashed", raw: "raw" }),
  createPkcePair: async () => ({
    challenge: "challenge",
    verifier: "verifier",
  }),
  createState: () => "state",
}))

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  discoverServer,
  fetchLocalBypassToken,
  requestLogout,
}))

const loadActions = async () => {
  vi.resetModules()
  const actions = await import("./actions")
  const store = await import("./store")
  const api = await import("./api")
  const { queryClient } = await import("@/api/query-client")
  return { actions, api, queryClient, store }
}

const currentOrigin = "https://chipin.example.com"
const targetOrigin = "https://other.example.com"
const discovery: Discovery = {
  telemetry: null,
  authProviders: ["google"],
  service: "chipin",
  signIn: "google",
  signup: "open",
}
const passingCheck = {
  apiVersion: 1,
  authProviders: ["google"],
  signupMode: "open" as const,
  status: "ok" as const,
}

beforeEach(() => {
  secure.clear()
  runtime.release = false
  checkServer.mockReset()
  discoverServer.mockReset()
  removePushDevice.mockReset()
  requestLogout.mockReset()
  fetchLocalBypassToken.mockReset()
  discoverServer.mockResolvedValue(discovery)
  requestLogout.mockResolvedValue(undefined)
})

const startSession = async (
  store: Awaited<ReturnType<typeof loadActions>>["store"]
) => {
  await store.adoptServer(currentOrigin, discovery, "session-token")
  const { createSessionActions } = await import("./actions")
  return createSessionActions()
}

const retried: Discovery = {
  telemetry: {
    environment: "production",
    errors: true,
    events: true,
    logs: true,
    posthog_host: "https://us.i.posthog.com",
    posthog_token: "phc_example",
    provider: "posthog",
    release: "abc123",
    replay_rate: 0,
  },
  authProviders: ["google", "apple"],
  service: "chipin",
  signIn: "local-bypass",
  signup: "invited",
}

describe("retry", () => {
  it("stores the server it discovers before it begins the local session", async () => {
    const { store } = await loadActions()
    await store.adoptServer(currentOrigin, discovery, null)
    const { createSessionActions } = await import("./actions")
    const session = createSessionActions()
    discoverServer.mockResolvedValue(retried)
    checkServer.mockResolvedValue({
      ...passingCheck,
      signupMode: "invited" as const,
    })
    fetchLocalBypassToken.mockResolvedValue("local-token")

    await session.retry()

    expect(store.getSession().token).toBe("local-token")
    expect(store.getSession().phase).toBe("ready")
    expect(store.getSession().authProviders).toEqual(["google", "apple"])
    expect(store.getSession().signIn).toBe("local-bypass")
    expect(store.getSession().signup).toBe("invited")
    expect(store.getSession().telemetry).toEqual(retried.telemetry)
    expect(secure.has("chipin.analytics")).toBe(false)
    expect(JSON.parse(secure.get("chipin.authProviders") ?? "null")).toEqual([
      "google",
      "apple",
    ])
    expect(secure.get("chipin.signInMode")).toBe("local-bypass")
    expect(secure.get("chipin.signupMode")).toBe("invited")
  })

  it("adopts the server's invite-only mode when discovery said open", async () => {
    const { store } = await loadActions()
    await store.adoptServer(currentOrigin, discovery, null)
    const { createSessionActions } = await import("./actions")
    const session = createSessionActions()
    discoverServer.mockResolvedValue(discovery)
    checkServer.mockResolvedValue({
      ...passingCheck,
      signupMode: "invited" as const,
    })

    await session.retry()

    expect(store.getSession().signup).toBe("invited")
  })
})

describe("connectForInvite", () => {
  it("changes nothing when the target server fails its check", async () => {
    const { queryClient, store } = await loadActions()
    const clearCache = vi.spyOn(queryClient, "clear")
    const session = await startSession(store)
    checkServer.mockResolvedValue({ status: "unreachable" })

    await expect(
      session.connectForInvite(targetOrigin, "abc123", null)
    ).rejects.toBeInstanceOf(ServerCheckError)

    expect(removePushDevice).not.toHaveBeenCalled()
    expect(requestLogout).not.toHaveBeenCalled()
    expect(clearCache).not.toHaveBeenCalled()
    expect(store.getSession().origin).toBe(currentOrigin)
    expect(store.getSession().token).toBe("session-token")
    expect(store.getSession().pendingInvite).toBeNull()
  })

  it("refuses a plain-http target in a release build before any request", async () => {
    runtime.release = true
    const { store } = await loadActions()
    const session = await startSession(store)

    await expect(
      session.connectForInvite("http://other.example.com", "abc123", null)
    ).rejects.toThrow(USE_HTTPS_MESSAGE)

    expect(checkServer).not.toHaveBeenCalled()
    expect(requestLogout).not.toHaveBeenCalled()
  })

  it("signs out of the current server and keeps the invite once the check passes", async () => {
    const { api, queryClient, store } = await loadActions()
    const clearCache = vi.spyOn(queryClient, "clear")
    const session = await startSession(store)
    checkServer.mockResolvedValue(passingCheck)

    await session.connectForInvite(
      targetOrigin,
      "abc123",
      "https://other.example.com/join/abc123"
    )

    expect(api.requestLogout).toHaveBeenCalledWith(
      currentOrigin,
      "session-token"
    )
    expect(removePushDevice).toHaveBeenCalled()
    expect(clearCache).toHaveBeenCalled()
    expect(store.getSession().origin).toBe(targetOrigin)
    expect(store.getSession().token).toBeNull()
    expect(store.getSession().phase).toBe("needs-sign-in")
    expect(store.getSession().pendingInvite).toEqual({
      pasted: "https://other.example.com/join/abc123",
      token: "abc123",
    })
  })

  it("changes nothing when the local token for the target cannot be fetched", async () => {
    const { store } = await loadActions()
    const session = await startSession(store)
    checkServer.mockResolvedValue(passingCheck)
    discoverServer.mockResolvedValue({ ...discovery, signIn: "local-bypass" })
    fetchLocalBypassToken.mockRejectedValue(
      new Error("fetch failed: java.net.ConnectException")
    )

    await expect(
      session.connectForInvite(targetOrigin, "abc123", null)
    ).rejects.toThrow("fetch failed: java.net.ConnectException")

    expect(requestLogout).not.toHaveBeenCalled()
    expect(store.getSession().origin).toBe(currentOrigin)
    expect(store.getSession().token).toBe("session-token")
    expect(store.getSession().pendingInvite).toBeNull()
  })

  it("changes nothing when the target cannot be discovered", async () => {
    const { store } = await loadActions()
    const session = await startSession(store)
    checkServer.mockResolvedValue(passingCheck)
    discoverServer.mockRejectedValue(new Error("Network request failed"))

    await expect(
      session.connectForInvite(targetOrigin, "abc123", null)
    ).rejects.toThrow("Network request failed")

    expect(removePushDevice).not.toHaveBeenCalled()
    expect(requestLogout).not.toHaveBeenCalled()
    expect(store.getSession().origin).toBe(currentOrigin)
    expect(store.getSession().token).toBe("session-token")
    expect(store.getSession().pendingInvite).toBeNull()
  })
})
