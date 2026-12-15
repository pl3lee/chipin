import * as SecureStore from "expo-secure-store"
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
const telemetry = {
  environment: "production",
  errors: true,
  events: true,
  logs: true,
  posthog_host: "https://us.i.posthog.com",
  posthog_token: "phc_example",
  provider: "posthog" as const,
  release: "abc123",
  replay_rate: 0,
}
const discovery: Discovery = {
  authProviders: ["google"],
  service: "chipin",
  signIn: "google",
  signup: "open",
  telemetry,
}

beforeEach(() => {
  secure.clear()
  discoverServer.mockReset()
})

describe("parseStoredPendingInvite", () => {
  it("reads an old token-only record", async () => {
    const store = await loadStore()
    expect(store.parseStoredPendingInvite("abc123")).toEqual({
      pasted: null,
      token: "abc123",
    })
  })

  it("reads a complete record as one value", async () => {
    const store = await loadStore()
    expect(
      store.parseStoredPendingInvite(
        JSON.stringify({
          pasted: "https://x.example/join/abc123",
          token: "abc123",
        })
      )
    ).toEqual({ pasted: "https://x.example/join/abc123", token: "abc123" })
  })

  it("returns null for empty or corrupt records", async () => {
    const store = await loadStore()
    expect(store.parseStoredPendingInvite(null)).toBeNull()
    expect(store.parseStoredPendingInvite("")).toBeNull()
    expect(store.parseStoredPendingInvite("{not json")).toBeNull()
  })
})

describe("legacy pending invite key", () => {
  it("deletes the retired chipin.pendingInvitePasted key on hydrate", async () => {
    secure.set("chipin.pendingInvitePasted", "https://old.example/join/abc123")
    const store = await loadStore()

    await store.hydrateSession()

    expect(secure.has("chipin.pendingInvitePasted")).toBe(false)
  })
})

describe("hydrateSession telemetry", () => {
  it("starts from fresh discovery and stores no telemetry destination", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    discoverServer.mockResolvedValue(discovery)
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().telemetry).toEqual(telemetry)
    expect(secure.has("chipin.analytics")).toBe(false)
    expect(secure.has("chipin.telemetry")).toBe(false)
  })

  it("clears a legacy persisted target and stays off when the server turns telemetry off", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    secure.set(
      "chipin.analytics",
      JSON.stringify({ host: "https://us.i.posthog.com", token: "phc_old" })
    )
    discoverServer.mockResolvedValue({ ...discovery, telemetry: null })
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().phase).toBe("ready")
    expect(store.getSession().telemetry).toBeNull()
    expect(secure.has("chipin.analytics")).toBe(false)
  })

  it("fails closed when fresh discovery cannot be reached", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    secure.set(
      "chipin.analytics",
      JSON.stringify({ host: "https://us.i.posthog.com", token: "phc_old" })
    )
    discoverServer.mockRejectedValue(new Error("offline"))
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().phase).toBe("ready")
    expect(store.getSession().telemetry).toBeNull()
    expect(secure.has("chipin.analytics")).toBe(false)
  })

  it("keeps the new server's telemetry when the old server answers late", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    let answer = (_value: Discovery) => {}
    let answering = () => {}
    const reading = new Promise<void>((resolve) => {
      answering = resolve
    })
    const store = await loadStore()
    const next = { ...telemetry, posthog_host: "https://eu.i.posthog.com" }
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
      { ...discovery, telemetry: next },
      "next-token"
    )
    answer(discovery)
    await hydrating

    expect(store.getSession().telemetry).toEqual(next)
    expect(secure.has("chipin.analytics")).toBe(false)
    expect(secure.has("chipin.telemetry")).toBe(false)
  })
})

describe("server adoption hook", () => {
  it("runs the registered hook before the adoption lands", async () => {
    const store = await loadStore()
    await store.adoptServer(origin, discovery, "session-token")
    const seen: Array<string | null> = []
    store.setBeforeServerAdopt(() => {
      seen.push(store.getSession().origin)
    })

    await store.adoptServer(
      "https://other.example.com",
      discovery,
      "next-token"
    )

    expect(seen).toEqual([origin])
    expect(store.getSession().origin).toBe("https://other.example.com")
    store.setBeforeServerAdopt(null)
  })
})

describe("session-scoped telemetry", () => {
  it("clears telemetry on token loss and ignores the stale discovery answer", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    let answer = (_value: Discovery) => {}
    let answering = () => {}
    const reading = new Promise<void>((resolve) => {
      answering = resolve
    })
    discoverServer.mockImplementation(() => {
      answering()
      return new Promise<Discovery>((resolve) => {
        answer = resolve
      })
    })
    const store = await loadStore()
    const hydrating = store.hydrateSession()
    await reading
    await store.clearToken()
    answer(discovery)
    await hydrating
    expect(store.getSession().telemetry).toBeNull()
    expect(store.getSession().token).toBeNull()
  })

  it("still applies discovery after a token rotation within the session", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.sessionToken", "session-token")
    let answer = (_value: Discovery) => {}
    let answering = () => {}
    const reading = new Promise<void>((resolve) => {
      answering = resolve
    })
    discoverServer.mockImplementation(() => {
      answering()
      return new Promise<Discovery>((resolve) => {
        answer = resolve
      })
    })
    const store = await loadStore()
    const hydrating = store.hydrateSession()
    await reading
    await store.persistToken("rotated-token")
    answer(discovery)
    await hydrating
    expect(store.getSession().telemetry).toEqual(telemetry)
    expect(store.getSession().token).toBe("rotated-token")
  })

  it("fetches fresh discovery for a new session on the same origin", async () => {
    const store = await loadStore()
    await store.adoptServer(origin, { ...discovery, telemetry: null }, null)
    discoverServer.mockResolvedValue(discovery)

    await store.persistSessionToken("fresh-token")
    await Promise.resolve()
    await Promise.resolve()
    await Promise.resolve()

    expect(store.getSession().telemetry).toEqual(telemetry)
    expect(discoverServer).toHaveBeenCalledWith(origin)
  })
})

describe("pending invite clearing", () => {
  it("clears a kept invite when the token is cleared on sign-out", async () => {
    const store = await loadStore()
    store.keepPendingInvite({ pasted: null, token: "abc123" })

    await store.clearToken()

    expect(store.getSession().pendingInvite).toBeNull()
    expect(secure.has("chipin.pendingInvite")).toBe(false)
  })

  it("clears a kept invite when the account is deleted", async () => {
    const store = await loadStore()
    store.keepPendingInvite({ pasted: null, token: "abc123" })

    await store.markAccountDeleted("Account deleted.")

    expect(store.getSession().pendingInvite).toBeNull()
    expect(secure.has("chipin.pendingInvite")).toBe(false)
  })
})

describe("pending push path", () => {
  it("stores a tapped notification path durably and clears it once opened", async () => {
    const store = await loadStore()

    await store.keepPendingPushPath(
      "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      1234
    )
    expect(store.getSession().pendingPushPath).toEqual({
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      storedAt: 1234,
    })
    expect(secure.get("chipin.pendingPushPath")).toBe(
      JSON.stringify({
        path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
        storedAt: 1234,
      })
    )

    await store.clearPendingPushPath()
    expect(store.getSession().pendingPushPath).toBeNull()
    expect(secure.has("chipin.pendingPushPath")).toBe(false)
  })

  it("does not record the path in memory when the durable write fails", async () => {
    const store = await loadStore()
    vi.spyOn(SecureStore, "setItemAsync").mockRejectedValueOnce(
      new Error("secure store unavailable")
    )

    await expect(
      store.keepPendingPushPath("/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90")
    ).rejects.toThrow("secure store unavailable")
    expect(store.getSession().pendingPushPath).toBeNull()
  })

  it("keeps a kept path when the token is cleared, for an expired session", async () => {
    const store = await loadStore()
    await store.keepPendingPushPath(
      "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      1234
    )

    await store.clearToken()

    expect(store.getSession().pendingPushPath).toEqual({
      path: "/expense/0f7a1c62-3c8b-4d28-9a5e-2b1f4c6d8e90",
      storedAt: 1234,
    })
  })

  it("restores a kept push path on the next launch", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.signInMode", "google")
    secure.set("chipin.authProviders", JSON.stringify(["google"]))
    secure.set("chipin.pendingPushPath", "/(tabs)/activity")
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().pendingPushPath).toEqual({
      path: "/(tabs)/activity",
      storedAt: 0,
    })
  })

  it("restores the stored time of a kept push path on the next launch", async () => {
    secure.set("chipin.origin", origin)
    secure.set("chipin.signInMode", "google")
    secure.set("chipin.authProviders", JSON.stringify(["google"]))
    secure.set(
      "chipin.pendingPushPath",
      JSON.stringify({ path: "/(tabs)/activity", storedAt: 9876 })
    )
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().pendingPushPath).toEqual({
      path: "/(tabs)/activity",
      storedAt: 9876,
    })
  })
})

describe("setup records hydration", () => {
  const recordA = {
    aboutSaved: false,
    origin: "https://a.example",
    personId: "person-a",
    skipped: true,
  }
  const recordB = {
    aboutSaved: true,
    origin: "https://b.example",
    personId: "person-b",
    skipped: false,
  }
  const seedRecords = () => {
    secure.set(
      "chipin.setupRecords",
      JSON.stringify({
        ["https://a.example\u0000person-a"]: recordA,
        ["https://b.example\u0000person-b"]: recordB,
      })
    )
  }

  it("loads records even when no server is stored, and a later write keeps them all", async () => {
    seedRecords()
    const store = await loadStore()

    await store.hydrateSession()

    expect(store.getSession().setupRecords).toEqual({
      ["https://a.example\u0000person-a"]: recordA,
      ["https://b.example\u0000person-b"]: recordB,
    })

    await store.adoptServer("https://a.example", discovery, null)
    store.recordSetupSkipped("person-c")

    const stored: unknown = JSON.parse(
      secure.get("chipin.setupRecords") ?? "{}"
    )
    expect(Object.keys(stored as Record<string, unknown>).sort()).toEqual([
      "https://a.example\u0000person-a",
      "https://a.example\u0000person-c",
      "https://b.example\u0000person-b",
    ])
  })

  it("clears a pending setup skip when the server is cleared", async () => {
    const store = await loadStore()
    store.markPendingSetupSkip()

    await store.clearServer()

    expect(store.getSession().pendingSetupSkip).toBe(false)
  })

  it("clears a pending setup skip when another server is adopted", async () => {
    const store = await loadStore()
    store.markPendingSetupSkip()

    await store.adoptServer(origin, discovery, null)

    expect(store.getSession().pendingSetupSkip).toBe(false)
  })
})
