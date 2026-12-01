import { describe, expect, it } from "vitest"

import type {
  ServerCheckFailure,
  ServerCheckFetch,
  ServerCheckResult,
} from "./server-check"
import {
  checkServer,
  ServerCheckError,
  serverCheckMessage,
} from "./server-check"

const info = (
  patch: Record<string, unknown> = {}
): Record<string, unknown> => ({
  api_version: 1,
  auth_providers: ["google"],
  service: "chipin",
  signup_mode: "open",
  ...patch,
})

const respondWith =
  (body: unknown, status = 200): ServerCheckFetch =>
  async () =>
    new Response(typeof body === "string" ? body : JSON.stringify(body), {
      headers: { "Content-Type": "application/json" },
      status,
    })

const failing: ServerCheckFetch = async () => {
  throw new TypeError("Network request failed")
}

const neverAnswers: ServerCheckFetch = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener("abort", () => {
      reject(new Error("aborted"))
    })
  })

const bodyThatStalls: ServerCheckFetch = async (_url, init) =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        init.signal?.addEventListener("abort", () => {
          controller.error(new Error("aborted"))
        })
      },
    }),
    { status: 200 }
  )

const bodyThatDrops: ServerCheckFetch = async () =>
  new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new TypeError("Network request failed"))
      },
    }),
    { status: 200 }
  )

const failure = (result: ServerCheckResult): ServerCheckError => {
  if (result.status === "ok") {
    throw new Error("expected the check to fail")
  }

  return new ServerCheckError(result)
}

describe("checkServer", () => {
  it("returns the server's contract", async () => {
    const result = await checkServer("https://getchipin.app", {
      fetchImpl: respondWith(info()),
    })

    expect(result).toEqual({
      apiVersion: 1,
      authProviders: ["google"],
      signupMode: "open",
      status: "ok",
    })
  })

  it("keeps a sign-in provider this build does not know", async () => {
    const result = await checkServer("https://chipin.example.com", {
      fetchImpl: respondWith(
        info({ auth_providers: ["google", "review", "carrier-pigeon"] })
      ),
    })

    expect(result).toEqual({
      apiVersion: 1,
      authProviders: ["google", "review", "carrier-pigeon"],
      signupMode: "open",
      status: "ok",
    })
  })

  it("reports an invite-only server", async () => {
    const result = await checkServer("https://chipin.example.com", {
      fetchImpl: respondWith(info({ signup_mode: "invited" })),
    })

    expect(result).toEqual({
      apiVersion: 1,
      authProviders: ["google"],
      signupMode: "invited",
      status: "ok",
    })
  })

  it("accepts a server that speaks a newer API", async () => {
    const result = await checkServer("https://chipin.example.com", {
      fetchImpl: respondWith(info({ api_version: 4 })),
    })

    expect(result.status).toBe("ok")
    expect(result.status === "ok" && result.apiVersion).toBe(4)
  })

  it("reads the server contract at /v1/server without a cookie", async () => {
    let requested = ""
    let accept = ""
    let credentials = ""
    const fetchImpl: ServerCheckFetch = async (url, init) => {
      requested = url
      accept = new Headers(init.headers).get("Accept") ?? ""
      credentials = init.credentials ?? ""

      return new Response(JSON.stringify(info()), { status: 200 })
    }

    await checkServer("https://chipin.example.com", { fetchImpl })

    expect(requested).toBe("https://chipin.example.com/v1/server")
    expect(accept).toBe("application/json")
    // A session cookie here would make a local server answer the following
    // /v1/me without the token the app hands to its API client.
    expect(credentials).toBe("omit")
  })

  it("says the official server is unavailable when it cannot be reached", async () => {
    const error = failure(
      await checkServer("https://getchipin.app", {
        fetchImpl: failing,
        official: true,
      })
    )

    expect(error.message).toBe("ChipIn is unavailable right now. Try again.")
    expect(error.retryable).toBe(true)
  })

  it("says it could not reach a custom server", async () => {
    const error = failure(
      await checkServer("https://chipin.example.com", { fetchImpl: failing })
    )

    expect(error.message).toBe(
      "Could not reach this server. Check the address and try again."
    )
    expect(error.retryable).toBe(false)
  })

  it("gives up on a server that does not answer in time", async () => {
    const result = await checkServer("https://chipin.example.com", {
      fetchImpl: neverAnswers,
      timeoutMs: 5,
    })

    expect(result.status).toBe("unreachable")
  })

  it("treats a 5xx from the official server as unavailable", async () => {
    const error = failure(
      await checkServer("https://getchipin.app", {
        fetchImpl: respondWith(
          "<html>503 Service Temporarily Unavailable</html>",
          503
        ),
        official: true,
      })
    )

    expect(error.message).toBe("ChipIn is unavailable right now. Try again.")
    expect(error.retryable).toBe(true)
  })

  it("treats a 5xx from a custom server as unreachable", async () => {
    const error = failure(
      await checkServer("https://chipin.example.com", {
        fetchImpl: respondWith("<html>502 Bad Gateway</html>", 502),
      })
    )

    expect(error.message).toBe(
      "Could not reach this server. Check the address and try again."
    )
    expect(error.retryable).toBe(false)
  })

  it("rejects an address that does not answer 200", async () => {
    const error = failure(
      await checkServer("https://captive.example.com", {
        fetchImpl: respondWith({ hello: "portal" }, 404),
      })
    )

    expect(error.message).toBe("This address is not a ChipIn server.")
  })

  it("treats a body that never arrives in time as unavailable", async () => {
    const error = failure(
      await checkServer("https://getchipin.app", {
        fetchImpl: bodyThatStalls,
        official: true,
        timeoutMs: 5,
      })
    )

    expect(error.message).toBe("ChipIn is unavailable right now. Try again.")
    expect(error.retryable).toBe(true)
  })

  it("treats a dropped body as unreachable", async () => {
    const error = failure(
      await checkServer("https://chipin.example.com", {
        fetchImpl: bodyThatDrops,
      })
    )

    expect(error.message).toBe(
      "Could not reach this server. Check the address and try again."
    )
  })

  it("rejects a 200 that is not JSON", async () => {
    const result = await checkServer("https://captive.example.com", {
      fetchImpl: respondWith("<html>Sign in to the wifi</html>"),
    })

    expect(result.status).toBe("not-chipin")
  })

  it("rejects a server that names another service", async () => {
    const result = await checkServer("https://chipin.example.com", {
      fetchImpl: respondWith(info({ service: "acme" })),
    })

    expect(result.status).toBe("not-chipin")
  })

  it("rejects a body without a numeric api_version", async () => {
    const result = await checkServer("https://chipin.example.com", {
      fetchImpl: respondWith(info({ api_version: "one" })),
    })

    expect(result.status).toBe("not-chipin")
  })

  it("refuses a server older than the app", async () => {
    const error = failure(
      await checkServer("https://chipin.example.com", {
        fetchImpl: respondWith(info({ api_version: 0 })),
      })
    )

    expect(error.message).toBe(
      "This server runs an older ChipIn version. Ask its owner to update it."
    )
  })
})

describe("serverCheckMessage", () => {
  it("has one sentence per failure", () => {
    const failures: ServerCheckFailure[] = [
      { status: "unavailable" },
      { status: "unreachable" },
      { status: "not-chipin" },
      { status: "too-old" },
    ]

    expect(failures.map(serverCheckMessage)).toEqual([
      "ChipIn is unavailable right now. Try again.",
      "Could not reach this server. Check the address and try again.",
      "This address is not a ChipIn server.",
      "This server runs an older ChipIn version. Ask its owner to update it.",
    ])
  })
})
