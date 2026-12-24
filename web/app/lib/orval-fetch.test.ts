import type { Telemetry } from "@chipin/core/telemetry"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { customFetch } from "./orval-fetch"
import { setCurrentTelemetry } from "./telemetry-relay"

const config = (): Telemetry => ({
  environment: "production",
  errors: true,
  events: true,
  logs: true,
  posthog_host: "https://eu.posthog.example",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "abc123",
  replay_rate: 0,
})

const REQUEST_ID = "019d37b7-0001-7aaa-8aaa-000000000001"
let apiFetch: ReturnType<typeof vi.fn>
let relayBodies: Array<Record<string, unknown>> = []

const relayCalls = () =>
  apiFetch.mock.calls.filter(([url]) => String(url).includes("/v1/telemetry"))

const flush = async () => {
  await Promise.resolve()
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  relayBodies = []
  apiFetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (String(url).includes("/v1/telemetry")) {
      relayBodies.push(
        JSON.parse(String(init?.body)) as Record<string, unknown>
      )
      return new Response(null, { status: 204 })
    }
    throw new Error("unconfigured")
  })
  vi.stubGlobal("fetch", apiFetch)
  setCurrentTelemetry(config())
})

afterEach(() => {
  vi.unstubAllGlobals()
  setCurrentTelemetry(null)
  vi.restoreAllMocks()
})

describe("customFetch telemetry", () => {
  it("reports a 5xx with status, duration and request id, never the path", async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      return new Response(JSON.stringify({ detail: "no" }), {
        headers: { "x-request-id": REQUEST_ID },
        status: 500,
      })
    })
    await expect(
      customFetch("/v1/groups?token=sekret", { method: "GET" })
    ).rejects.toThrow()
    await flush()
    expect(relayBodies).toHaveLength(1)
    expect(relayBodies[0]).toMatchObject({
      event: "api_failed",
      platform: "web",
      request_id: REQUEST_ID,
      status: 500,
    })
    expect(JSON.stringify(relayBodies)).not.toContain("sekret")
    expect(JSON.stringify(relayBodies)).not.toContain("/v1/groups")
  })

  it("reports network failure and the expense product failure", async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      throw new TypeError("offline")
    })
    await expect(
      customFetch("/v1/expenses", { method: "POST" })
    ).rejects.toThrow("offline")
    await flush()
    expect(relayBodies.map((b) => b.event)).toEqual([
      "network_failed",
      "expense_submission_failed",
    ])
  })

  it("reports receipt upload failures as upload plus product event", async () => {
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      return new Response("{}", { status: 502 })
    })
    await expect(
      customFetch("/v1/expenses/abc/receipt", { method: "PUT" })
    ).rejects.toThrow()
    await flush()
    expect(relayBodies.map((b) => b.event)).toEqual([
      "upload_failed",
      "receipt_upload_failed",
    ])
  })

  it("reports auth failure only on 401 and nothing on 422 or routine 4xx", async () => {
    for (const status of [401, 422, 404]) {
      relayBodies = []
      apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
        if (String(url).includes("/v1/telemetry")) {
          relayBodies.push(JSON.parse(String(init?.body)))
          return new Response(null, { status: 204 })
        }
        return new Response("{}", { status })
      })
      await expect(customFetch("/v1/me", { method: "GET" })).rejects.toThrow()
      await flush()
      if (status === 401)
        expect(relayBodies.map((b) => b.event)).toEqual(["auth_failed"])
      else expect(relayBodies).toEqual([])
    }
  })

  it("reports a slow success and skips aborts", async () => {
    vi.spyOn(performance, "now")
      .mockReturnValueOnce(0)
      .mockReturnValueOnce(1500)
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      return new Response("{}", {
        headers: { "content-type": "application/json" },
        status: 200,
      })
    })
    await customFetch("/v1/me", { method: "GET" })
    await flush()
    expect(relayBodies.map((b) => b.event)).toEqual(["slow_request"])
    expect(relayBodies[0]?.duration_ms).toBe(1500)

    relayBodies = []
    const abort = new DOMException("aborted", "AbortError")
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      throw abort
    })
    await expect(customFetch("/v1/me", { method: "GET" })).rejects.toThrow()
    await flush()
    expect(relayBodies).toEqual([])
  })

  it("never breaks the call when the relay itself fails, and never recurses", async () => {
    apiFetch.mockImplementation(async (url: string, _init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) throw new Error("relay down")
      return new Response("{}", { status: 500 })
    })
    await expect(
      customFetch("/v1/telemetry", { method: "POST" })
    ).rejects.toThrow()
    await flush()
    expect(relayBodies).toEqual([])
    await expect(customFetch("/v1/groups", { method: "GET" })).rejects.toThrow()
    await flush()
    expect(relayCalls().length).toBe(2) // the direct telemetry call plus its one relay report
  })

  it("drops a report when the server changed mid-flight", async () => {
    let finish: ((value: Response) => void) | undefined
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      return await new Promise<Response>((resolve) => {
        finish = resolve
      })
    })
    const pending = customFetch("/v1/groups", { method: "GET" })
    setCurrentTelemetry(null)
    finish?.(new Response("{}", { status: 500 }))
    await expect(pending).rejects.toThrow()
    await flush()
    expect(relayBodies).toEqual([])
  })

  it("sends nothing when telemetry is disabled", async () => {
    setCurrentTelemetry(null)
    apiFetch.mockImplementation(async (url: string, init?: RequestInit) => {
      if (String(url).includes("/v1/telemetry")) {
        relayBodies.push(JSON.parse(String(init?.body)))
        return new Response(null, { status: 204 })
      }
      return new Response("{}", { status: 500 })
    })
    await expect(customFetch("/v1/groups", { method: "GET" })).rejects.toThrow()
    await flush()
    expect(relayBodies).toEqual([])
  })
})

describe("customFetch avatar images", () => {
  const AVATAR_ID = "0195df03-b401-7000-8000-00000000a001"

  it("returns a Blob only for successful JPEG and PNG avatar GETs", async () => {
    const images = [
      ["image/jpeg", new Uint8Array([0xff, 0xd8, 0xff, 0xe0])],
      ["image/png", new Uint8Array([0x89, 0x50, 0x4e, 0x47])],
    ] as const
    for (const [contentType, bytes] of images) {
      apiFetch.mockResolvedValueOnce(
        new Response(bytes, {
          headers: { "content-type": contentType },
          status: 200,
        })
      )
      const result = await customFetch<{
        data: Blob
        headers: Headers
        status: number
      }>(`/v1/avatars/${AVATAR_ID}`, { method: "GET" })

      expect(result.data).toBeInstanceOf(Blob)
      expect(result.data.type).toBe(contentType)
      expect(new Uint8Array(await result.data.arrayBuffer())).toEqual(bytes)
    }

    apiFetch.mockResolvedValueOnce(
      Response.json({ detail: "avatar not found" }, { status: 404 })
    )
    await expect(
      customFetch<{ data: Blob }>(`/v1/avatars/${AVATAR_ID}`, {
        method: "GET",
      })
    ).rejects.toMatchObject({ message: "avatar not found", status: 404 })

    apiFetch.mockResolvedValueOnce(
      new Response("receipt", {
        headers: { "content-type": "image/png" },
        status: 200,
      })
    )
    const receipt = await customFetch<{ data: unknown }>(
      "/v1/expenses/0195df03-b401-7000-8000-00000000e001/receipt",
      { method: "GET" }
    )
    expect(receipt.data).toBe("receipt")
  })
})
