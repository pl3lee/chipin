import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const captureServerError = vi.hoisted(() => vi.fn())

vi.mock("~/lib/analytics.server", () => ({ captureServerError }))

const loadEntry = async () => {
  vi.resetModules()
  return import("./entry.server")
}

// A route error response, the shape React Router answers a loader, an action or
// the document with when it refuses the request instead of crashing.
const routeError = (status: number) => ({
  data: new Error('No route matches URL "/wp-admin/install.php"'),
  internal: true,
  status,
  statusText: "",
})

beforeEach(() => {
  captureServerError.mockReset()
  vi.spyOn(console, "error").mockImplementation(() => undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe("handleError", () => {
  it("reports nothing for a route error answered with a 4xx", async () => {
    const entry = await loadEntry()

    entry.handleError(routeError(404), { request: new Request("http://x/") })

    expect(captureServerError).not.toHaveBeenCalled()
    expect(console.error).not.toHaveBeenCalled()
  })

  it("reports an error thrown while the server renders", async () => {
    const entry = await loadEntry()
    const error = new Error("boom")

    entry.handleError(error, { request: new Request("http://x/") })

    expect(console.error).toHaveBeenCalledWith(error)
    expect(captureServerError).toHaveBeenCalledWith(error, expect.anything())
  })

  it("reports nothing for a request whose caller went away", async () => {
    const entry = await loadEntry()
    const controller = new AbortController()
    controller.abort()

    entry.handleError(new Error("boom"), {
      request: new Request("http://x/", { signal: controller.signal }),
    })

    expect(captureServerError).not.toHaveBeenCalled()
    expect(console.error).not.toHaveBeenCalled()
  })
})
