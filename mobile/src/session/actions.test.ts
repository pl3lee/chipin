import type { QueryClient } from "@tanstack/react-query"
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
  requestLogout,
}))

const loadActions = async () => {
  vi.resetModules()
  const actions = await import("./actions")
  const store = await import("./store")
  const api = await import("./api")
  return { actions, api, store }
}

const currentOrigin = "https://chipin.example.com"
const targetOrigin = "https://other.example.com"
const discovery: Discovery = {
  analytics: null,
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
  discoverServer.mockResolvedValue(discovery)
  requestLogout.mockResolvedValue(undefined)
})

const fakeQueryClient = () => ({ clear: vi.fn() }) as unknown as QueryClient

const startSession = async (
  store: Awaited<ReturnType<typeof loadActions>>["store"],
  queryClient: QueryClient = fakeQueryClient()
) => {
  await store.adoptServer(currentOrigin, discovery, "session-token")
  const { createSessionActions } = await import("./actions")
  return createSessionActions({ queryClient })
}

describe("connectForInvite", () => {
  it("changes nothing when the target server fails its check", async () => {
    const { store } = await loadActions()
    const queryClient = fakeQueryClient()
    const session = await startSession(store, queryClient)
    checkServer.mockResolvedValue({ status: "unreachable" })

    await expect(
      session.connectForInvite(targetOrigin, "abc123")
    ).rejects.toBeInstanceOf(ServerCheckError)

    expect(removePushDevice).not.toHaveBeenCalled()
    expect(requestLogout).not.toHaveBeenCalled()
    expect(vi.mocked(queryClient.clear)).not.toHaveBeenCalled()
    expect(store.getSession().origin).toBe(currentOrigin)
    expect(store.getSession().token).toBe("session-token")
    expect(store.getSession().pendingInvite).toBeNull()
  })

  it("refuses a plain-http target in a release build before any request", async () => {
    runtime.release = true
    const { store } = await loadActions()
    const session = await startSession(store)

    await expect(
      session.connectForInvite("http://other.example.com", "abc123")
    ).rejects.toThrow(USE_HTTPS_MESSAGE)

    expect(checkServer).not.toHaveBeenCalled()
    expect(requestLogout).not.toHaveBeenCalled()
  })

  it("signs out of the current server and keeps the invite once the check passes", async () => {
    const { api, store } = await loadActions()
    const queryClient = fakeQueryClient()
    const session = await startSession(store, queryClient)
    checkServer.mockResolvedValue(passingCheck)

    await session.connectForInvite(targetOrigin, "abc123")

    expect(api.requestLogout).toHaveBeenCalledWith(
      currentOrigin,
      "session-token"
    )
    expect(removePushDevice).toHaveBeenCalled()
    expect(store.getSession().origin).toBe(targetOrigin)
    expect(store.getSession().token).toBeNull()
    expect(store.getSession().phase).toBe("needs-sign-in")
    expect(store.getSession().pendingInvite).toBe("abc123")
  })

  it("changes nothing when the target cannot be discovered", async () => {
    const { store } = await loadActions()
    const session = await startSession(store)
    checkServer.mockResolvedValue(passingCheck)
    discoverServer.mockRejectedValue(new Error("Network request failed"))

    await expect(
      session.connectForInvite(targetOrigin, "abc123")
    ).rejects.toThrow("Network request failed")

    expect(removePushDevice).not.toHaveBeenCalled()
    expect(requestLogout).not.toHaveBeenCalled()
    expect(store.getSession().origin).toBe(currentOrigin)
    expect(store.getSession().token).toBe("session-token")
    expect(store.getSession().pendingInvite).toBeNull()
  })
})
