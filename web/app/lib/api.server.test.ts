import { afterEach, describe, expect, it, vi } from "vitest"

const API_ORIGIN = "http://localhost:8080"

const ME_BODY = JSON.stringify({
  avatar_url: "",
  default_currency: "USD",
  email: "dev@chipin.local",
  id: "11111111-1111-1111-1111-111111111111",
  is_deleted: false,
  is_placeholder: false,
  name: "Dev Person",
})

type ApiModule = typeof import("~/lib/api.server")
type SessionModule = typeof import("~/lib/session.server")

// env.server reads process.env when it is imported, so the flag has to be set
// before the modules under test load.
const loadApi = async (localAuthBypass: boolean) => {
  vi.stubEnv("LOCAL_AUTH_BYPASS", localAuthBypass ? "true" : "false")
  vi.resetModules()

  const session = (await import("~/lib/session.server")) as SessionModule
  const api = (await import("~/lib/api.server")) as ApiModule

  return { api, session }
}

const staleSessionCookie = async (session: SessionModule) => {
  const cookie = await session.setSessionToken("stale-session-token")
  return cookie.split(";")[0] ?? ""
}

const apiRequest = (
  cookie?: string,
  init: RequestInit = {},
  path = "/v1/me"
) => {
  const headers = new Headers(init.headers)
  if (cookie) {
    headers.set("Cookie", cookie)
  }

  return new Request(`${API_ORIGIN}${path}`, { ...init, headers })
}

const headerOf = (call: [RequestInfo | URL, RequestInit?]) =>
  new Headers(call[1]?.headers ?? {})

const unauthorized = () => new Response(null, { status: 401 })

const authenticated = () =>
  new Response(ME_BODY, {
    headers: {
      Authorization: "Bearer fresh-session-token",
      "Content-Type": "application/json",
    },
    status: 200,
  })

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe("fetchApi with LOCAL_AUTH_BYPASS", () => {
  it("retries without credentials when a stale session cookie is rejected", async () => {
    const { api, session } = await loadApi(true)
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(authenticated())
    vi.stubGlobal("fetch", fetchMock)

    const result = await api.fetchApi(
      apiRequest(await staleSessionCookie(session))
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(headerOf(fetchMock.mock.calls[0]).get("Authorization")).toBe(
      "Bearer stale-session-token"
    )
    expect(headerOf(fetchMock.mock.calls[1]).has("Authorization")).toBe(false)
    expect(result.response.status).toBe(200)
    expect(result.sessionCookie).toContain("chipin_session=")
  })

  it("keeps the request body when it retries", async () => {
    const { api, session } = await loadApi(true)
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(authenticated())
    vi.stubGlobal("fetch", fetchMock)

    const body = JSON.stringify({ name: "Groceries", total_minor: 1234 })
    await api.fetchApi(
      apiRequest(await staleSessionCookie(session), { body, method: "POST" })
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const firstBody = fetchMock.mock.calls[0]?.[1]?.body
    const retryBody = fetchMock.mock.calls[1]?.[1]?.body
    expect(firstBody).toBeInstanceOf(ArrayBuffer)
    expect(retryBody).toBe(firstBody)
    expect(new TextDecoder().decode(retryBody as ArrayBuffer)).toBe(body)
  })

  it("does not retry a credential-less request", async () => {
    const { api } = await loadApi(true)
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(unauthorized())
    vi.stubGlobal("fetch", fetchMock)

    const result = await api.fetchApi(apiRequest())

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.response.status).toBe(401)
    expect(result.sessionCookie).toBeUndefined()
  })

  it("does not retry when the bypass is off", async () => {
    const { api, session } = await loadApi(false)
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(unauthorized())
    vi.stubGlobal("fetch", fetchMock)

    const result = await api.fetchApi(
      apiRequest(await staleSessionCookie(session))
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.response.status).toBe(401)
    expect(result.sessionCookie).toBeUndefined()
  })
})

describe("fetchApi with the request's own Authorization", () => {
  const withCallerToken = async (session: SessionModule) =>
    apiRequest(await staleSessionCookie(session), {
      headers: { Authorization: "Bearer review-session-token" },
    })

  it("keeps the caller's token instead of the cookie's", async () => {
    const { api, session } = await loadApi(false)
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await api.fetchApi(await withCallerToken(session))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(headerOf(fetchMock.mock.calls[0]).get("Authorization")).toBe(
      "Bearer review-session-token"
    )
  })

  it("falls back to the cookie when the header is empty", async () => {
    const { api, session } = await loadApi(false)
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 200 }))
    vi.stubGlobal("fetch", fetchMock)

    await api.fetchApi(
      apiRequest(await staleSessionCookie(session), {
        headers: { Authorization: "" },
      })
    )

    expect(headerOf(fetchMock.mock.calls[0]).get("Authorization")).toBe(
      "Bearer stale-session-token"
    )
  })

  it("answers the caller's 401 instead of retrying as the bypass user", async () => {
    const { api, session } = await loadApi(true)
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(unauthorized())
    vi.stubGlobal("fetch", fetchMock)

    const result = await api.fetchApi(await withCallerToken(session))

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.response.status).toBe(401)
  })

  it("gives the proxy's answer no session cookie", async () => {
    const { api, session } = await loadApi(false)
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockResolvedValue(authenticated())
    )

    const response = await api.proxyApiRequest(await withCallerToken(session))

    expect(response.headers.get("Set-Cookie")).toBeNull()
    expect(response.headers.get("Authorization")).toBeNull()
  })
})

describe("getOptionalUser with LOCAL_AUTH_BYPASS", () => {
  it("signs the stale cookie holder in as the local dev person", async () => {
    const { session } = await loadApi(true)
    const auth = await import("~/lib/auth.server")
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(authenticated())
    vi.stubGlobal("fetch", fetchMock)

    const result = await auth.getOptionalUser(
      apiRequest(await staleSessionCookie(session))
    )

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(result.user?.email).toBe("dev@chipin.local")
    expect(result.headers.get("Set-Cookie")).toContain("chipin_session=")
  })

  it("still signs out a stale cookie holder when the bypass is off", async () => {
    const { session } = await loadApi(false)
    const auth = await import("~/lib/auth.server")
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(unauthorized())
    vi.stubGlobal("fetch", fetchMock)

    const result = await auth.getOptionalUser(
      apiRequest(await staleSessionCookie(session))
    )

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result.user).toBeNull()
    expect(result.headers.get("Set-Cookie")).toContain("chipin_session=")
  })
})

describe("completeOnboarding", () => {
  it("answers a completion the network never delivered", async () => {
    const { api, session } = await loadApi(false)
    vi.stubGlobal(
      "fetch",
      vi.fn<typeof fetch>().mockRejectedValue(new TypeError("fetch failed"))
    )

    const result = await api.completeOnboarding(
      apiRequest(await staleSessionCookie(session), { method: "POST" })
    )

    expect(result.ok).toBe(false)
    expect(result.response).toBeUndefined()
  })

  it("keeps the status of a refused completion", async () => {
    const { api } = await loadApi(false)
    vi.stubGlobal(
      "fetch",
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 503 }))
    )

    const result = await api.completeOnboarding(
      apiRequest(undefined, { method: "POST" })
    )

    expect(result.ok).toBe(false)
    expect(result.response?.status).toBe(503)
  })
})

describe("proxyStreamingApiRequest", () => {
  it("streams the body and forwards Authorization unchanged", async () => {
    const { api } = await loadApi(false)
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("event: message\ndata: {}\n\n", {
        headers: {
          "Content-Type": "text/event-stream",
          "Set-Cookie": "upstream=1",
        },
        status: 200,
      })
    )
    vi.stubGlobal("fetch", fetchMock)

    const response = await api.proxyStreamingApiRequest(
      new Request("http://localhost:5179/mcp", {
        body: JSON.stringify({ jsonrpc: "2.0" }),
        headers: {
          Authorization: "Bearer cia_live_token",
          Cookie: "chipin_session=web-session",
          "Content-Type": "application/json",
        },
        method: "POST",
      })
    )

    const init = fetchMock.mock.calls[0]?.[1]
    const sentHeaders = new Headers(init?.headers)
    expect(sentHeaders.get("Authorization")).toBe("Bearer cia_live_token")
    expect(sentHeaders.has("Cookie")).toBe(false)
    expect(init?.body).toBeInstanceOf(ReadableStream)
    expect(init).toMatchObject({ duplex: "half", method: "POST" })
    expect(response.headers.get("content-type")).toBe("text/event-stream")
    expect(response.headers.get("set-cookie")).toBeNull()
    expect(await response.text()).toContain("event: message")
  })

  it("does not attach a body to a GET", async () => {
    const { api } = await loadApi(false)
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 202 }))
    vi.stubGlobal("fetch", fetchMock)

    await api.proxyStreamingApiRequest(
      new Request("http://localhost:5179/mcp", {
        headers: { Authorization: "Bearer cia_live_token" },
      })
    )

    const init = fetchMock.mock.calls[0]?.[1]
    expect(init?.body).toBeUndefined()
    expect(init).toMatchObject({ duplex: "half", method: "GET" })
  })
})

describe("proxyApiRequest avatar upload cap", () => {
  const MAX_AVATAR_REQUEST_BYTES = 6 * 1024 * 1024

  const streamedAvatarPut = (
    body: ReadableStream<Uint8Array>,
    headers?: HeadersInit
  ) => {
    const init: RequestInit & { duplex: "half" } = {
      body,
      duplex: "half",
      headers,
      method: "PUT",
    }
    return new Request(`${API_ORIGIN}/v1/me/avatar`, init)
  }

  const expectAvatarTooLargeProblem = async (response: Response) => {
    expect(response.headers.get("content-type")).toBe(
      "application/problem+json"
    )
    await expect(response.json()).resolves.toEqual({
      detail: "avatar request must be 6 MiB or smaller",
      key: "invalid_request",
      status: 413,
      title: "Request Entity Too Large",
    })
  }

  const chunkedStream = (
    chunkCount: number,
    state: { canceled: boolean; pulls: number }
  ) =>
    new ReadableStream<Uint8Array>({
      cancel() {
        state.canceled = true
      },
      pull(controller) {
        if (state.pulls >= chunkCount) {
          controller.close()
          return
        }
        state.pulls += 1
        controller.enqueue(new Uint8Array(1024 * 1024))
      },
    })

  it("answers 413 from Content-Length without reading or calling the API", async () => {
    const { api } = await loadApi(false)
    const fetchMock = vi.fn<typeof fetch>()
    vi.stubGlobal("fetch", fetchMock)
    const state = { canceled: false, pulls: 0 }

    const response = await api.proxyApiRequest(
      streamedAvatarPut(chunkedStream(16, state), {
        "Content-Length": String(MAX_AVATAR_REQUEST_BYTES + 1),
      })
    )

    expect(response.status).toBe(413)
    await expectAvatarTooLargeProblem(response)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(state.pulls).toBeLessThan(16)
  })

  it("forwards a 6 MiB stream and stops early over the cap with 413", async () => {
    const { api } = await loadApi(false)
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal("fetch", fetchMock)
    const allowed = { canceled: false, pulls: 0 }

    const accepted = await api.proxyApiRequest(
      streamedAvatarPut(chunkedStream(6, allowed))
    )

    expect(accepted.status).toBe(204)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const forwarded = fetchMock.mock.calls[0]?.[1]?.body
    expect(forwarded).toBeInstanceOf(ArrayBuffer)
    expect((forwarded as ArrayBuffer).byteLength).toBe(MAX_AVATAR_REQUEST_BYTES)

    fetchMock.mockClear()
    const oversized = { canceled: false, pulls: 0 }
    const rejected = await api.proxyApiRequest(
      streamedAvatarPut(chunkedStream(16, oversized))
    )

    expect(rejected.status).toBe(413)
    await expectAvatarTooLargeProblem(rejected)
    expect(fetchMock).not.toHaveBeenCalled()
    expect(oversized.pulls).toBe(7)
    expect(oversized.canceled).toBe(true)
  })
})

describe("deleteAccount", () => {
  const call = async (response: Response) => {
    const { api, session } = await loadApi(false)
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValue(response))

    return api.deleteAccount(
      apiRequest(await staleSessionCookie(session), { method: "DELETE" })
    )
  }

  it("clears the session cookie after the deletion", async () => {
    const result = await call(new Response(null, { status: 204 }))

    expect(result.ok).toBe(true)
    expect(result.headers.get("Set-Cookie")).toContain("chipin_session=")
  })

  it("clears the session cookie when the API rejects it", async () => {
    const result = await call(new Response(null, { status: 401 }))

    expect(result.ok).toBe(false)
    expect(result.headers.get("Set-Cookie")).toContain("chipin_session=")
  })

  it("keeps the session cookie when the deletion fails", async () => {
    const result = await call(new Response(null, { status: 500 }))

    expect(result.ok).toBe(false)
    expect(result.headers.has("Set-Cookie")).toBe(false)
  })
})
