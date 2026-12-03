import { beforeEach, describe, expect, it, vi } from "vitest"

const sdk = vi.hoisted(() => ({
  identify: vi.fn(),
  init: vi.fn(),
  reset: vi.fn(),
}))

vi.mock("posthog-js", () => ({ default: sdk }))

const loadClient = async () => {
  vi.resetModules()
  return import("./analytics-browser")
}

beforeEach(() => {
  sdk.identify.mockClear()
  sdk.init.mockClear()
  sdk.reset.mockClear()
})

describe("startAnalytics", () => {
  it("starts nothing when the server announces no analytics", async () => {
    const client = await loadClient()

    client.startAnalytics(null)

    expect(sdk.init).not.toHaveBeenCalled()
    client.identifyAnalytics("019d37b7-0001-7aaa-8aaa-000000000001")
    client.resetAnalytics()
    expect(sdk.identify).not.toHaveBeenCalled()
    expect(sdk.reset).not.toHaveBeenCalled()
  })

  it("starts PostHog without autocapture or session recording", async () => {
    const client = await loadClient()

    client.startAnalytics({
      posthogHost: "https://us.i.posthog.com",
      posthogToken: "phc_example",
    })

    expect(sdk.init).toHaveBeenCalledWith("phc_example", {
      api_host: "https://us.i.posthog.com",
      autocapture: false,
      capture_exceptions: true,
      disable_session_recording: true,
      mask_all_element_attributes: true,
      mask_all_text: true,
      person_profiles: "identified_only",
    })
  })
})
