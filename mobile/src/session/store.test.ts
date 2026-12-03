import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Discovery } from "./api"

const secure = vi.hoisted(() => new Map<string, string>())
const discoverServer = vi.hoisted(() => vi.fn())

vi.mock("expo-secure-store", () => ({
  deleteItemAsync: async (key: string) => {
    secure.delete(key)
  },
  getItemAsync: async (key: string) => secure.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => {
    secure.set(key, value)
  },
}))

vi.mock("./api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api")>()),
  discoverServer,
}))

const loadStore = async () => {
  vi.resetModules()
  return import("./store")
}

const origin = "http://10.0.2.2:8080"
const discovery = {
  analytics: { host: "https://us.i.posthog.com", token: "phc_example" },
  authProviders: ["google"],
  service: "chipin" as const,
  signIn: "google" as const,
  signup: "open" as const,
}

beforeEach(() => {
  secure.clear()
  discoverServer.mockReset()
})

describe("hydrateSession", () => {
  it("starts reporting on an upgrade when the launch already had a session", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    discoverServer.mockResolvedValue(discovery)
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().analytics).toEqual(discovery.analytics)
    expect(secure.get("chipin.analytics")).toBe(
      JSON.stringify(discovery.analytics)
    )
  })

  it("stops reporting when the server turned PostHog off", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    secure.set(
      "chipin.analytics",
      JSON.stringify({ host: "https://us.i.posthog.com", token: "phc_old" })
    )
    discoverServer.mockResolvedValue({ ...discovery, analytics: null })
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().phase).toBe("ready")
    expect(store.getSession().analytics).toBeNull()
    expect(secure.has("chipin.analytics")).toBe(false)
  })

  it("keeps the new server's target when the old server answers late", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    let answer = (_value: Discovery) => {}
    let answering = () => {}
    const reading = new Promise<void>((resolve) => {
      answering = resolve
    })
    const store = await loadStore()
    const next = {
      host: "https://eu.i.posthog.com",
      token: "phc_next",
    }
    discoverServer.mockImplementation(() => {
      answering()
      return new Promise<Discovery>((resolve) => {
        answer = resolve
      })
    })

    const hydrating = store.hydrateSession()
    await reading
    await store.adoptServer(
      "http://10.0.2.2:9090",
      { ...discovery, analytics: next },
      "next-token"
    )
    answer(discovery)
    await hydrating

    expect(store.getSession().analytics).toEqual(next)
    expect(JSON.parse(secure.get("chipin.analytics") ?? "null")).toEqual(next)
  })
})
