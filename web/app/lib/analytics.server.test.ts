import { beforeEach, describe, expect, it, vi } from "vitest"

const sent = vi.hoisted(() => [] as unknown[][])
const readServerInfo = vi.hoisted(() => vi.fn())

vi.mock("posthog-node", () => ({
  PostHog: class {
    captureException(...args: unknown[]) {
      sent.push(args)
    }
  },
}))

vi.mock("~/lib/server-info.server", () => ({ readServerInfo }))

const loadServer = async () => {
  vi.resetModules()
  return import("./analytics.server")
}

beforeEach(() => {
  sent.length = 0
  readServerInfo.mockReset()
})

describe("captureServerError", () => {
  it("reports nothing when the server announces no analytics", async () => {
    readServerInfo.mockResolvedValue({ analytics: null })
    const server = await loadServer()

    await server.captureServerError(new Error("boom"), new Request("http://x/"))

    expect(sent).toHaveLength(0)
  })

  it("reports the error without the path or its invite token", async () => {
    readServerInfo.mockResolvedValue({
      analytics: {
        posthogHost: "https://us.i.posthog.com",
        posthogToken: "phc_example",
      },
    })
    const server = await loadServer()
    const request = new Request(
      "https://app.example/join/0d1f2e3c4b5a69788796a5b4c3d2e1f0"
    )

    await server.captureServerError(new Error("boom"), request)

    expect(sent).toHaveLength(1)
    const [error, options] = sent[0] as [
      Error,
      { distinctId: string; properties: Record<string, unknown> },
    ]
    expect(error.message).toBe("boom")
    expect(options.distinctId).toBe("chipin-web")
    expect(options.properties).toEqual({ http_method: "GET" })
    expect(JSON.stringify(options)).not.toContain("0d1f2e3c")
  })
})
