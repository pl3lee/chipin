import { createServer, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { gunzipSync } from "node:zlib"
import { afterAll, describe, expect, it } from "vitest"
import {
  captureBrowserError,
  startBrowserTelemetry,
  stopBrowserTelemetry,
} from "./analytics-browser"

const bodies: string[] = []
let server: Server | null = null

const startMock = async (): Promise<string> => {
  server = createServer((request, response) => {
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
    server?.listen(0, "127.0.0.1", resolve)
  })
  const address = server.address() as AddressInfo
  return `http://127.0.0.1:${address.port}`
}

afterAll(async () => {
  stopBrowserTelemetry()
  server?.closeAllConnections()
  await new Promise<void>((resolve) => {
    if (!server) {
      resolve()
      return
    }
    server.close(() => resolve())
  })
}, 10000)

describe("real PostHog SDK against a local mock", () => {
  it("delivers a sanitized exception carrying the trusted token", async () => {
    const host = await startMock()
    startBrowserTelemetry({
      environment: "production",
      errors: true,
      events: true,
      logs: false,
      posthog_host: host,
      posthog_token: "phc_live_test",
      provider: "posthog",
      release: "abc123",
      replay_rate: 0.5,
    })
    const error = new TypeError("boom https://app.example/join/x?token=sekret")
    error.stack =
      "TypeError: boom\n at go (https://x.example/app.js?token=sekret:1:1)"
    captureBrowserError(error)
    stopBrowserTelemetry()
    const deadline = Date.now() + 8000
    while (Date.now() < deadline) {
      if (bodies.some((body) => body.includes("phc_live_test"))) {
        break
      }
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
    const received = bodies.join("\n")
    expect(received).toContain("phc_live_test")
    expect(received).toContain("chipin")
    expect(received).not.toContain("sekret")
    expect(received).not.toContain("$pathname")
    expect(received).not.toContain("$snapshot")
  }, 12000)
})
