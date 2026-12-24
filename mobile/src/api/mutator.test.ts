import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Discovery } from "@/session/api"

const secure = vi.hoisted(() => new Map<string, string>())

// The push module reaches the Expo runtime, which reads this build flag.
Object.assign(globalThis, { __DEV__: false })

vi.mock("expo-notifications", () => ({}))
vi.mock("react-native", () => ({ Platform: { OS: "android" } }))
vi.mock("@/lib/runtime-config", () => ({ easProjectId: null }))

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
  telemetry: null,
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

const telemetryDiscovery: Discovery = {
  ...discovery,
  telemetry: {
    environment: "local",
    errors: true,
    events: true,
    logs: true,
    posthog_host: "https://us.i.posthog.com",
    posthog_token: "phc_example",
    provider: "posthog",
    release: "unknown",
    replay_rate: 0,
  },
}

const REQUEST_ID = "0195df03-b401-7000-8000-000000000099"

const relayBodies = (fetchMock: ReturnType<typeof vi.fn>): unknown[] =>
  fetchMock.mock.calls
    .filter(([url]) => String(url).includes("/v1/telemetry"))
    .map(([, init]) => JSON.parse(String((init as RequestInit).body)))

describe("diagnostics", () => {
  it("reports a server failure with status, duration and request id, never the path", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/v1/telemetry")
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ detail: "boom" }), {
            headers: {
              "Content-Type": "application/json",
              "X-Request-ID": REQUEST_ID,
            },
            status: 503,
          })
    )
    vi.stubGlobal("fetch", fetchMock)
    const now = vi.spyOn(Date, "now")
    now.mockReturnValueOnce(1000).mockReturnValueOnce(1250)

    await expect(customFetch("/v1/expenses/secret-id")).rejects.toMatchObject({
      status: 503,
    })

    expect(relayBodies(fetchMock)).toEqual([
      {
        duration_ms: 250,
        event: "api_failed",
        platform: "android",
        request_id: REQUEST_ID,
        status: 503,
      },
    ])
    const [, relayInit] = fetchMock.mock.calls.find(([url]) =>
      String(url).includes("/v1/telemetry")
    ) as unknown as [string, RequestInit]
    expect((relayInit.headers as Record<string, string>).Authorization).toBe(
      "Bearer session-token"
    )
    now.mockRestore()
  })

  it("reports a slow success and stays quiet for a fast one", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/v1/telemetry")
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ ok: true }), {
            headers: { "Content-Type": "application/json" },
            status: 200,
          })
    )
    vi.stubGlobal("fetch", fetchMock)
    const now = vi.spyOn(Date, "now")
    now.mockReturnValueOnce(0).mockReturnValueOnce(1500)

    await customFetch("/v1/me")

    expect(relayBodies(fetchMock)).toEqual([
      {
        duration_ms: 1500,
        event: "slow_request",
        platform: "android",
        status: 200,
      },
    ])
    now.mockRestore()
  })

  it("reports a network failure and still throws the original error", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const failure = new TypeError("Network request failed")
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/v1/telemetry")) {
        return new Response(null, { status: 204 })
      }
      throw failure
    })
    vi.stubGlobal("fetch", fetchMock)

    await expect(customFetch("/v1/me")).rejects.toBe(failure)
    expect(relayBodies(fetchMock)).toEqual([
      expect.objectContaining({ event: "network_failed", platform: "android" }),
    ])
  })

  it("does not report routine client errors or the relay itself", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/v1/telemetry")
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ detail: "nope" }), {
            headers: { "Content-Type": "application/json" },
            status: 404,
          })
    )
    vi.stubGlobal("fetch", fetchMock)

    await expect(customFetch("/v1/me")).rejects.toMatchObject({ status: 404 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it("never breaks a successful request when the relay fails", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/v1/telemetry")) {
        throw new Error("relay down")
      }
      return new Response(JSON.stringify({ detail: "boom" }), {
        headers: { "Content-Type": "application/json" },
        status: 500,
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    await expect(customFetch("/v1/me")).rejects.toMatchObject({ status: 500 })
  })

  it("drops a report whose server changed while the request was in flight", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    let answer: (response: Response) => void = () => {}
    const pending = new Promise<Response>((resolve) => {
      answer = resolve
    })
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/v1/telemetry")
        ? new Response(null, { status: 204 })
        : pending
    )
    vi.stubGlobal("fetch", fetchMock)

    const request = customFetch("/v1/me")
    const expectation = expect(request).rejects.toMatchObject({ status: 500 })
    await store.adoptServer(
      "https://other.example.com",
      telemetryDiscovery,
      "next-token"
    )
    answer(
      new Response(JSON.stringify({ detail: "boom" }), {
        headers: { "Content-Type": "application/json" },
        status: 500,
      })
    )
    await expectation

    expect(relayBodies(fetchMock)).toEqual([])
  })

  it("classifies a receipt upload failure as an upload, not a generic failure", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const fetchMock = vi.fn(async (url: string) =>
      String(url).includes("/v1/telemetry")
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify({ detail: "boom" }), {
            headers: { "Content-Type": "application/json" },
            status: 500,
          })
    )
    vi.stubGlobal("fetch", fetchMock)

    await expect(
      customFetch("/v1/expenses/abc/receipt", { method: "PUT" })
    ).rejects.toMatchObject({ status: 500 })

    expect(relayBodies(fetchMock)).toEqual([
      expect.objectContaining({ event: "upload_failed", status: 500 }),
      expect.objectContaining({ event: "receipt_upload_failed", status: 500 }),
    ])
  })
})

describe("fire-and-forget diagnostics", () => {
  const hangingRelay = () => {
    let release: () => void = () => undefined
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    return { gate, release }
  }

  it("an unresolved relay cannot delay a successful response", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const relay = hangingRelay()
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/v1/telemetry")) {
        await relay.gate
        return new Response(null, { status: 204 })
      }
      return new Response(JSON.stringify({ detail: "boom" }), {
        headers: { "Content-Type": "application/json" },
        status: 500,
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    const outcome = await Promise.race([
      customFetch("/v1/me").then(
        () => "resolved",
        () => "rejected"
      ),
      new Promise<string>((resolve) =>
        setTimeout(() => resolve("timed-out"), 300)
      ),
    ])
    relay.release()
    expect(outcome).toBe("rejected")
  })

  it("an unresolved relay cannot delay session teardown on a 401", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, telemetryDiscovery, "session-token")
    const relay = hangingRelay()
    const fetchMock = vi.fn(async (url: string) => {
      if (String(url).includes("/v1/telemetry")) {
        await relay.gate
        return new Response(null, { status: 204 })
      }
      return new Response(JSON.stringify({ detail: "expired" }), {
        headers: { "Content-Type": "application/json" },
        status: 401,
      })
    })
    vi.stubGlobal("fetch", fetchMock)

    const outcome = await Promise.race([
      customFetch("/v1/me").then(
        () => "resolved",
        () => "rejected"
      ),
      new Promise<string>((resolve) =>
        setTimeout(() => resolve("timed-out"), 300)
      ),
    ])
    relay.release()
    expect(outcome).toBe("rejected")
    expect(store.getSession().token).toBeNull()
  })
})

describe("binary avatar responses", () => {
  it("returns a Blob for a successful JPEG avatar GET", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(bytes, {
            headers: { "Content-Type": "image/jpeg" },
            status: 200,
          })
      )
    )

    const result = await customFetch<{
      data: Blob
      headers: Headers
      status: number
    }>("/v1/avatars/0195df03-b401-7000-8000-00000000a001")

    expect(result.status).toBe(200)
    expect(result.data).toBeInstanceOf(Blob)
    expect(Array.from(new Uint8Array(await result.data.arrayBuffer()))).toEqual(
      Array.from(bytes)
    )
  })

  it("returns a Blob for a successful PNG avatar GET", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(bytes, {
            headers: { "Content-Type": "image/png; charset=binary" },
            status: 200,
          })
      )
    )

    const result = await customFetch<{
      data: Blob
      headers: Headers
      status: number
    }>("/v1/avatars/0195df03-b401-7000-8000-00000000a001")

    expect(result.data).toBeInstanceOf(Blob)
    expect(Array.from(new Uint8Array(await result.data.arrayBuffer()))).toEqual(
      Array.from(bytes)
    )
  })

  it("keeps a receipt image GET as text rather than an avatar Blob", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response("receipt", {
            headers: { "Content-Type": "image/png" },
            status: 200,
          })
      )
    )

    const result = await customFetch<{
      data: unknown
      headers: Headers
      status: number
    }>("/v1/expenses/0195df03-b401-7000-8000-00000000e001/receipt", {
      method: "GET",
    })

    expect(result.data).toBe("receipt")
  })

  it("keeps JSON parsing for an ordinary successful GET", async () => {
    const { customFetch, store } = await load()
    await store.adoptServer(origin, discovery, "session-token")
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ avatar_url: "" }))
    )

    const result = await customFetch<{
      data: { avatar_url: string }
      headers: Headers
      status: number
    }>("/v1/me")

    expect(result.data).toEqual({ avatar_url: "" })
  })
})
