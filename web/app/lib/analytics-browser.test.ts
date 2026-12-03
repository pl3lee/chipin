import { beforeEach, describe, expect, it, vi } from "vitest"

const instance = vi.hoisted(() => ({
  identify: vi.fn(),
  reset: vi.fn(),
  shutdown: vi.fn(),
}))
const sdk = vi.hoisted(() => ({ init: vi.fn() }))

vi.mock("posthog-js", () => ({ default: sdk }))

const loadClient = async () => {
  vi.resetModules()
  return import("./analytics-browser")
}

const target = {
  posthogHost: "https://us.i.posthog.com",
  posthogToken: "phc_example",
}

beforeEach(() => {
  sdk.init.mockReset()
  sdk.init.mockReturnValue(instance)
  instance.identify.mockClear()
  instance.reset.mockClear()
  instance.shutdown.mockClear()
})

describe("startAnalytics", () => {
  it("starts nothing when the server announces no analytics", async () => {
    const client = await loadClient()

    client.startAnalytics(null)

    expect(sdk.init).not.toHaveBeenCalled()
    client.identifyAnalytics("019d37b7-0001-7aaa-8aaa-000000000001")
    client.resetAnalytics()
    expect(instance.identify).not.toHaveBeenCalled()
    expect(instance.reset).not.toHaveBeenCalled()
  })

  it("starts PostHog with events, identify and exceptions only", async () => {
    const client = await loadClient()

    client.startAnalytics(target)

    expect(sdk.init).toHaveBeenCalledWith(
      "phc_example",
      expect.objectContaining({
        api_host: "https://us.i.posthog.com",
        autocapture: false,
        capture_dead_clicks: false,
        capture_exceptions: true,
        capture_pageleave: false,
        capture_pageview: false,
        capture_performance: false,
        disable_conversations: true,
        disable_external_dependency_loading: true,
        disable_product_tours: true,
        disable_session_recording: true,
        disable_surveys: true,
        enable_heatmaps: false,
        mask_all_element_attributes: true,
        mask_all_text: true,
        person_profiles: "identified_only",
      }),
      "chipin_1"
    )
    client.identifyAnalytics("019d37b7-0001-7aaa-8aaa-000000000001")
    expect(instance.identify).toHaveBeenCalledWith(
      "019d37b7-0001-7aaa-8aaa-000000000001"
    )
  })

  it("removes the page address and search terms from every report", async () => {
    const client = await loadClient()
    client.startAnalytics(target)
    const config = sdk.init.mock.calls[0]?.[1] as {
      before_send: (event: {
        event: string
        properties?: Record<string, unknown>
      }) => { properties?: Record<string, unknown> }
    }
    const event = {
      event: "$exception",
      properties: {
        $current_url: "https://app.example/claim?claim_attempt_token=secret",
        $exception_level: "error",
        $referrer: "https://app.example/search?q=alice",
      },
    }

    const redacted = config.before_send(event)

    expect(redacted.properties).toEqual({ $exception_level: "error" })
  })

  it("stops the client when the server turns analytics off", async () => {
    const client = await loadClient()
    client.startAnalytics(target)

    client.startAnalytics(null)

    expect(instance.reset).toHaveBeenCalled()
    expect(instance.shutdown).toHaveBeenCalled()
    client.identifyAnalytics("019d37b7-0001-7aaa-8aaa-000000000001")
    expect(instance.identify).not.toHaveBeenCalled()
  })

  it("replaces the client when the server names another project", async () => {
    const client = await loadClient()
    client.startAnalytics(target)

    client.startAnalytics({
      posthogHost: "https://us.i.posthog.com",
      posthogToken: "phc_other",
    })

    expect(instance.shutdown).toHaveBeenCalled()
    expect(sdk.init).toHaveBeenCalledTimes(2)
    expect(sdk.init.mock.calls[1]?.[0]).toBe("phc_other")
  })
})
