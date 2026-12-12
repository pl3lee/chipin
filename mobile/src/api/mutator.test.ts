import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Discovery } from "@/session/api"

const secure = vi.hoisted(() => new Map<string, string>())

// The push module reaches the Expo runtime, which reads this build flag.
Object.assign(globalThis, { __DEV__: false })

vi.mock("expo-notifications", () => ({}))
vi.mock("react-native", () => ({ Platform: { OS: "android" } }))
vi.mock("@/lib/runtime-config", () => ({ easProjectId: null }))

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value)
  },
}))

const load = async () => {
  vi.resetModules()
  const { queryClient } = await import("@/api/query-client")
  const { customFetch } = await import("./mutator")
  const store = await import("@/session/store")
  const { endSession } = await import("@/session/lifecycle")
  const { registerExpiredSessionHandler } = await import("@/session/expiry")
  registerExpiredSessionHandler(() => endSession("expired"))
  return { customFetch, queryClient, store }
}

const origin = "https://chipin.example.com"
const discovery: Discovery = {
  analytics: null,
  authProviders: ["google"],
  service: "chipin",
  signIn: "google",
  signup: "open",
}

beforeEach(() => {
  secure.clear()
  vi.unstubAllGlobals()
})

describe("a 401", () => {
  it("ends the session with the query cache and this phone's push registration cleared", async () => {
    const { customFetch, queryClient, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    secure.set("chipin.pushToken", "ExpoPushToken[phone]")
    queryClient.setQueryData(["v1/me"], { name: "Someone else" })
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ detail: "expired" }), {
          headers: { "Content-Type": "application/json" },
          status: 401,
        })
    )
    vi.stubGlobal("fetch", fetchMock)

    await expect(customFetch("/v1/me")).rejects.toMatchObject({ status: 401 })

    expect(store.getSession().token).toBeNull()
    expect(store.getSession().phase).toBe("needs-sign-in")
    expect(queryClient.getQueryCache().getAll()).toHaveLength(0)
    expect(secure.has("chipin.pushToken")).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})
