import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { gunzipSync } from "node:zlib"
import { afterEach, describe, expect, it } from "vitest"
import {
  captureBrowserError,
  startBrowserTelemetry,
  stopBrowserTelemetry,
} from "./analytics-browser"

type MockCollector = {
  bodies: string[]
  close: () => Promise<void>
  host: string
}

const startMock = async (): Promise<MockCollector> => {
  const bodies: string[] = []
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on("data", (chunk: Buffer) => {
      chunks.push(chunk)
    })
    request.on("end", () => {
      const raw = Buffer.concat(chunks)
      let body = raw.toString()
      if (raw[0] === 0x1f && raw[1] === 0x8b) {
        try {
          body = gunzipSync(raw).toString()
        } catch {
          body = ""
        }
      }
      bodies.push(body)
      response.writeHead(200, { "content-type": "application/json" })
      response.end("{}")
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address() as AddressInfo
  return {
    bodies,
    close: async () => {
      server.closeAllConnections()
      await new Promise<void>((resolve) => server.close(() => resolve()))
    },
    host: `http://127.0.0.1:${address.port}`,
  }
}

const configFor = (host: string, token: string) => ({
  environment: "production",
  errors: true,
  events: true,
  logs: false,
  posthog_host: host,
  posthog_token: token,
  provider: "posthog" as const,
  release: "abc123",
  replay_rate: 0,
})

const waitFor = async (
  find: () => boolean,
  timeoutMs: number
): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (find()) {
      return true
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return find()
}

const collectors: MockCollector[] = []

const mock = async (): Promise<MockCollector> => {
  const collector = await startMock()
  collectors.push(collector)
  return collector
}

afterEach(async () => {
  stopBrowserTelemetry()
  await Promise.all(collectors.splice(0).map((collector) => collector.close()))
}, 10000)

describe("real PostHog SDK against a local mock", () => {
  it("delivers a sanitized exception on the normal flush, without shutdown", async () => {
    const collector = await mock()
    startBrowserTelemetry(configFor(collector.host, "phc_live_test"))
    const error = new TypeError("boom https://app.example/join/x?token=sekret")
    error.stack =
      "TypeError: boom\n at go (https://x.example/app.js?token=sekret:1:1)"
    captureBrowserError(error)
    const arrived = await waitFor(
      () => collector.bodies.some((body) => body.includes("phc_live_test")),
      10000
    )
    const received = collector.bodies.join("\n")
    expect(arrived).toBe(true)
    expect(received).toContain("chipin")
    expect(received).not.toContain("sekret")
    expect(received).not.toContain("$pathname")
    expect(received).not.toContain("$set_once")
    expect(received).not.toContain("$snapshot")
  }, 15000)

  it("discards a pending exception on switch instead of beaconing it to the old host", async () => {
    const a = await mock()
    const b = await mock()
    startBrowserTelemetry(configFor(a.host, "phc_a"))
    const pending = new RangeError("pending https://x.example/?token=sekret-a")
    pending.stack =
      "RangeError: pending\n at go (https://x.example/app.js?token=sekret-a:1:1)"
    captureBrowserError(pending)
    startBrowserTelemetry(configFor(b.host, "phc_b"))
    const after = new TypeError("after switch")
    after.stack = "TypeError: after\n at go (https://x.example/app.js:1:1)"
    captureBrowserError(after)
    const arrivedAtB = await waitFor(
      () => b.bodies.some((body) => body.includes("TypeError")),
      10000
    )
    await new Promise((resolve) => setTimeout(resolve, 3500))
    const aReceived = a.bodies.join("\n")
    const bReceived = b.bodies.join("\n")
    expect(arrivedAtB).toBe(true)
    expect(aReceived).not.toContain("RangeError")
    expect(aReceived).not.toContain("sekret-a")
    expect(bReceived).toContain("TypeError")
    expect(bReceived).toContain("phc_b")
    expect(bReceived).not.toContain("RangeError")
    expect(bReceived).not.toContain("sekret-a")
  }, 20000)
})
