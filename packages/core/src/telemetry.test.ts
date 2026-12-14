import { describe, expect, it } from "vitest"
import {
  type ReportBody,
  ReportBodyEvent,
  ReportBodyPlatform,
} from "./generated/model"
import {
  buildReport,
  diagnosticEvents,
  parseTelemetry,
  replayEligible,
  type Telemetry,
  type TelemetryEvent,
  type TelemetryPlatform,
} from "./telemetry"

const posthogTelemetry = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "production",
  errors: true,
  events: true,
  logs: true,
  posthog_host: "https://us.i.posthog.com",
  posthog_token: "phc_example",
  provider: "posthog",
  release: "abc123",
  replay_rate: 0.25,
  ...overrides,
})

const otlpTelemetry = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "production",
  errors: true,
  events: true,
  logs: false,
  posthog_host: "",
  posthog_token: "",
  provider: "otlp",
  release: "abc123",
  replay_rate: 0,
  ...overrides,
})

const logsOnlyTelemetry = (overrides: Partial<Telemetry> = {}): Telemetry => ({
  environment: "local",
  errors: false,
  events: false,
  logs: true,
  posthog_host: "",
  posthog_token: "",
  provider: "off",
  release: "unknown",
  replay_rate: 0,
  ...overrides,
})

describe("parseTelemetry", () => {
  it("returns a fresh copy of a valid PostHog discovery", () => {
    const input = posthogTelemetry()
    const parsed = parseTelemetry(input)
    expect(parsed).toEqual(input)
    expect(parsed).not.toBe(input)
  })

  it("accepts OTLP and logs-only discoveries", () => {
    expect(parseTelemetry(otlpTelemetry())).toEqual(otlpTelemetry())
    expect(parseTelemetry(logsOnlyTelemetry())).toEqual(logsOnlyTelemetry())
  })

  it("accepts independent events and errors gates", () => {
    expect(parseTelemetry(posthogTelemetry({ errors: false }))).toEqual(
      posthogTelemetry({ errors: false })
    )
    expect(parseTelemetry(posthogTelemetry({ events: false }))).toEqual(
      posthogTelemetry({ events: false })
    )
  })

  it("accepts a replay-only PostHog discovery", () => {
    const replayOnly = posthogTelemetry({
      errors: false,
      events: false,
      logs: false,
    })
    expect(parseTelemetry(replayOnly)).toEqual(replayOnly)
  })

  it("returns null for absent or malformed discoveries", () => {
    for (const value of [null, undefined, "posthog", 1, true, []]) {
      expect(parseTelemetry(value)).toBeNull()
    }
    expect(parseTelemetry({ ...posthogTelemetry(), release: 1 })).toBeNull()
    expect(parseTelemetry({ ...posthogTelemetry(), events: "true" })).toBeNull()
    const { release: _release, ...missingRelease } = posthogTelemetry()
    expect(parseTelemetry(missingRelease)).toBeNull()
    const { replay_rate: _rate, ...missingRate } = posthogTelemetry()
    expect(parseTelemetry(missingRate)).toBeNull()
  })

  it("drops unknown fields instead of mirroring them", () => {
    const parsed = parseTelemetry({
      ...otlpTelemetry(),
      headers: { authorization: "secret" },
      unexpected: "field",
    })
    expect(parsed).toEqual(otlpTelemetry())
  })

  it("rejects unknown or differently cased providers", () => {
    expect(
      parseTelemetry(posthogTelemetry({ provider: "mixpanel" as never }))
    ).toBeNull()
    expect(
      parseTelemetry(posthogTelemetry({ provider: "POSTHOG" as never }))
    ).toBeNull()
  })

  it("rejects events or errors enabled while the provider is off", () => {
    expect(parseTelemetry(logsOnlyTelemetry({ events: true }))).toBeNull()
    expect(parseTelemetry(logsOnlyTelemetry({ errors: true }))).toBeNull()
  })

  it("rejects a replay rate for a non-PostHog provider", () => {
    expect(parseTelemetry(otlpTelemetry({ replay_rate: 0.5 }))).toBeNull()
    expect(parseTelemetry(logsOnlyTelemetry({ replay_rate: 0.5 }))).toBeNull()
  })

  it("requires both PostHog fields to be empty for a non-PostHog provider", () => {
    expect(
      parseTelemetry(otlpTelemetry({ posthog_token: "phc_example" }))
    ).toBeNull()
    expect(
      parseTelemetry(
        otlpTelemetry({ posthog_host: "https://us.i.posthog.com" })
      )
    ).toBeNull()
    expect(
      parseTelemetry(logsOnlyTelemetry({ posthog_token: "phc_example" }))
    ).toBeNull()
  })

  it("returns null for a fully disabled discovery", () => {
    expect(parseTelemetry(logsOnlyTelemetry({ logs: false }))).toBeNull()
    expect(
      parseTelemetry(
        posthogTelemetry({
          errors: false,
          events: false,
          logs: false,
          replay_rate: 0,
        })
      )
    ).toBeNull()
  })

  it("requires a complete PostHog destination when PostHog is needed", () => {
    expect(parseTelemetry(posthogTelemetry({ posthog_token: "" }))).toBeNull()
    expect(parseTelemetry(posthogTelemetry({ posthog_host: "" }))).toBeNull()
    expect(
      parseTelemetry(posthogTelemetry({ posthog_token: "phc example" }))
    ).toBeNull()
    expect(
      parseTelemetry(
        posthogTelemetry({ events: false, errors: false, posthog_token: "" })
      )
    ).toBeNull()
  })

  it("accepts HTTP only on loopback and rejects unsafe origins", () => {
    expect(
      parseTelemetry(
        posthogTelemetry({ posthog_host: "http://localhost:8080" })
      )
    ).not.toBeNull()
    expect(
      parseTelemetry(
        posthogTelemetry({ posthog_host: "http://127.0.0.1:8080" })
      )
    ).not.toBeNull()
    expect(
      parseTelemetry(posthogTelemetry({ posthog_host: "http://[::1]:8080" }))
    ).not.toBeNull()
    expect(
      parseTelemetry(
        posthogTelemetry({ posthog_host: "https://example.com/posthog" })
      )
    ).not.toBeNull()

    for (const host of [
      "http://posthog.example.com",
      "http://10.0.0.1:8080",
      "https://user:pass@us.i.posthog.com",
      "https://user@us.i.posthog.com",
      "https://us.i.posthog.com?token=secret",
      "https://us.i.posthog.com#fragment",
      "ftp://us.i.posthog.com",
      "us.i.posthog.com",
      " https://us.i.posthog.com",
      "https://us.i.posthog.com ",
      "//us.i.posthog.com",
    ]) {
      expect(
        parseTelemetry(posthogTelemetry({ posthog_host: host }))
      ).toBeNull()
    }
  })

  it("rejects an invalid PostHog origin even when it is not needed", () => {
    expect(
      parseTelemetry(
        posthogTelemetry({
          errors: false,
          events: false,
          logs: true,
          posthog_host: "http://posthog.example.com",
          replay_rate: 0,
        })
      )
    ).toBeNull()
  })

  it("bounds the replay rate as a fraction", () => {
    expect(parseTelemetry(posthogTelemetry({ replay_rate: 0 }))).not.toBeNull()
    expect(parseTelemetry(posthogTelemetry({ replay_rate: 1 }))).not.toBeNull()
    for (const rate of [-0.1, 1.1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(parseTelemetry(posthogTelemetry({ replay_rate: rate }))).toBeNull()
    }
  })
})

describe("buildReport", () => {
  it("returns null without a config, failing closed on server isolation", () => {
    for (const event of [
      "api_failed",
      "unexpected_error",
      "onboarding_completed",
    ] as const) {
      expect(buildReport(null, "web", event)).toBeNull()
    }
  })

  it("gates operational events on logs alone", () => {
    expect(buildReport(logsOnlyTelemetry(), "web", "api_failed")).toEqual({
      event: "api_failed",
      platform: "web",
    })
    expect(
      buildReport(posthogTelemetry({ logs: false }), "ios", "network_failed")
    ).toBeNull()
    expect(
      buildReport(otlpTelemetry({ logs: false }), "android", "slow_request")
    ).toBeNull()
  })

  it("gates product events on a non-off provider and events", () => {
    expect(
      buildReport(posthogTelemetry(), "web", "onboarding_completed")
    ).toEqual({ event: "onboarding_completed", platform: "web" })
    expect(buildReport(otlpTelemetry(), "ios", "settle_up_started")).toEqual({
      event: "settle_up_started",
      platform: "ios",
    })
    expect(
      buildReport(
        posthogTelemetry({ events: false }),
        "web",
        "expense_submission_failed"
      )
    ).toBeNull()
    expect(
      buildReport(
        logsOnlyTelemetry({ events: true }),
        "web",
        "receipt_upload_failed"
      )
    ).toBeNull()
  })

  it("sends unexpected_error only to OTLP errors", () => {
    expect(buildReport(otlpTelemetry(), "web", "unexpected_error")).toEqual({
      event: "unexpected_error",
      platform: "web",
    })
    expect(
      buildReport(posthogTelemetry(), "web", "unexpected_error")
    ).toBeNull()
    expect(
      buildReport(otlpTelemetry({ errors: false }), "web", "unexpected_error")
    ).toBeNull()
  })

  it("accepts only allowlisted platforms and relay events", () => {
    for (const platform of ["web", "web_server", "ios", "android"] as const) {
      expect(
        buildReport(logsOnlyTelemetry(), platform, "api_failed")
      ).not.toBeNull()
    }
    expect(
      buildReport(logsOnlyTelemetry(), "windows" as never, "api_failed")
    ).toBeNull()
    expect(
      buildReport(logsOnlyTelemetry(), "web", "signed_up" as never)
    ).toBeNull()
    expect(
      buildReport(logsOnlyTelemetry(), "web", "custom_event" as never)
    ).toBeNull()
  })

  it("includes only validated details and omits absent ones", () => {
    const report = buildReport(otlpTelemetry(), "web", "unexpected_error", {
      duration_ms: 250,
      request_id: "0195DF03-B401-7000-8000-000000000099",
      status: 500,
    })
    expect(report).toEqual({
      duration_ms: 250,
      event: "unexpected_error",
      platform: "web",
      request_id: "0195df03-b401-7000-8000-000000000099",
      status: 500,
    })
    const bare = buildReport(logsOnlyTelemetry(), "web", "api_failed", {})
    expect(bare).toEqual({ event: "api_failed", platform: "web" })
    expect(bare && "status" in bare).toBe(false)
  })

  it("returns null for invalid details instead of sending a partial report", () => {
    const config = logsOnlyTelemetry()
    for (const details of [
      { status: 99 },
      { status: 600 },
      { status: 200.5 },
      { status: Number.NaN },
      { duration_ms: -1 },
      { duration_ms: 600001 },
      { duration_ms: 1.5 },
      { duration_ms: Number.POSITIVE_INFINITY },
      { request_id: "not-a-uuid" },
      { request_id: "" },
    ]) {
      expect(buildReport(config, "web", "api_failed", details)).toBeNull()
    }
  })

  it("accepts the detail boundaries", () => {
    expect(
      buildReport(logsOnlyTelemetry(), "web", "api_failed", {
        duration_ms: 0,
        status: 100,
      })
    ).toEqual({
      duration_ms: 0,
      event: "api_failed",
      platform: "web",
      status: 100,
    })
    expect(
      buildReport(logsOnlyTelemetry(), "web", "api_failed", {
        duration_ms: 600000,
        status: 599,
      })
    ).not.toBeNull()
  })

  it("ignores extra detail fields and returns a fresh object", () => {
    const details = {
      status: 500,
      user_id: "someone-else",
    } as never
    const first = buildReport(logsOnlyTelemetry(), "web", "api_failed", details)
    const second = buildReport(
      logsOnlyTelemetry(),
      "web",
      "api_failed",
      details
    )
    expect(first).toEqual({
      event: "api_failed",
      platform: "web",
      status: 500,
    })
    expect(first).not.toBe(second)
  })
})

describe("diagnosticEvents", () => {
  it("skips the relay, discovery and health paths", () => {
    for (const [method, path] of [
      ["POST", "/v1/telemetry"],
      ["GET", "/v1/server"],
      ["GET", "/healthz"],
      ["GET", "/auth/mobile/discovery"],
      ["POST", "/v1/telemetry?secret=1"],
    ] as const) {
      expect(diagnosticEvents(method, path, 500, 10)).toEqual([])
      expect(diagnosticEvents(method, path, null, 10)).toEqual([])
    }
  })

  it("reports slow successful responses at 1000ms and above only", () => {
    expect(diagnosticEvents("GET", "/v1/expenses", 200, 999)).toEqual([])
    expect(diagnosticEvents("GET", "/v1/expenses", 200, 1000)).toEqual([
      "slow_request",
    ])
    expect(diagnosticEvents("POST", "/v1/expenses", 201, 5000)).toEqual([
      "slow_request",
    ])
  })

  it("skips expected validation failures and routine 4xx", () => {
    expect(diagnosticEvents("POST", "/v1/expenses", 422, 10)).toEqual([])
    expect(diagnosticEvents("POST", "/v1/expenses", 422, 5000)).toEqual([])
    for (const status of [400, 403, 404, 409, 429]) {
      expect(diagnosticEvents("GET", "/v1/groups", status, 5000)).toEqual([])
    }
  })

  it("reports only auth_failed on 401", () => {
    expect(diagnosticEvents("GET", "/v1/me", 401, 10)).toEqual(["auth_failed"])
    expect(diagnosticEvents("GET", "/v1/me", 401, 5000)).toEqual([
      "auth_failed",
    ])
    expect(diagnosticEvents("POST", "/v1/expenses", 401, 10)).toEqual([
      "auth_failed",
    ])
    expect(diagnosticEvents("PUT", "/v1/expenses/e1/receipt", 401, 10)).toEqual(
      ["auth_failed"]
    )
  })

  it("classifies generic failures and network errors", () => {
    expect(diagnosticEvents("GET", "/v1/groups", 500, 10)).toEqual([
      "api_failed",
    ])
    expect(diagnosticEvents("GET", "/v1/groups", 503, 5000)).toEqual([
      "api_failed",
    ])
    expect(diagnosticEvents("GET", "/v1/groups", null, 10)).toEqual([
      "network_failed",
    ])
    expect(diagnosticEvents("DELETE", "/v1/expenses/e1", 500, 10)).toEqual([
      "api_failed",
    ])
  })

  it("adds expense_submission_failed to expense writes on failure", () => {
    expect(diagnosticEvents("POST", "/v1/expenses", 500, 10)).toEqual([
      "api_failed",
      "expense_submission_failed",
    ])
    expect(diagnosticEvents("PUT", "/v1/expenses/e1", 502, 10)).toEqual([
      "api_failed",
      "expense_submission_failed",
    ])
    expect(diagnosticEvents("post", "/v1/expenses", null, 10)).toEqual([
      "network_failed",
      "expense_submission_failed",
    ])
    expect(diagnosticEvents("POST", "/v1/expenses/preview", 500, 10)).toEqual([
      "api_failed",
    ])
    expect(
      diagnosticEvents("POST", "/v1/expenses/e1/comments", 500, 10)
    ).toEqual(["api_failed"])
  })

  it("classifies receipt uploads without a generic failure event", () => {
    expect(diagnosticEvents("PUT", "/v1/expenses/e1/receipt", 500, 10)).toEqual(
      ["upload_failed", "receipt_upload_failed"]
    )
    expect(
      diagnosticEvents("PUT", "/v1/expenses/e1/receipt", null, 10)
    ).toEqual(["upload_failed", "receipt_upload_failed"])
    expect(diagnosticEvents("GET", "/v1/expenses/e1/receipt", 500, 10)).toEqual(
      ["api_failed"]
    )
    expect(
      diagnosticEvents("DELETE", "/v1/expenses/e1/receipt", 500, 10)
    ).toEqual(["api_failed"])
  })

  it("classifies full URLs without returning the path or query", () => {
    expect(
      diagnosticEvents(
        "GET",
        "https://chipin.example.com/v1/expenses?token=secret",
        500,
        10
      )
    ).toEqual(["api_failed"])
    expect(diagnosticEvents("GET", "v1/expenses", 500, 10)).toEqual([
      "api_failed",
    ])
  })

  it("returns nothing for invalid statuses and durations", () => {
    for (const status of [0, 99, 600, 200.5, Number.NaN]) {
      expect(diagnosticEvents("GET", "/v1/groups", status, 5000)).toEqual([])
    }
    expect(diagnosticEvents("GET", "/v1/groups", 200, Number.NaN)).toEqual([])
    expect(diagnosticEvents("GET", "/v1/groups", 200, -1)).toEqual([])
  })
})

describe("generated ReportBody enums", () => {
  it("derives TelemetryEvent and TelemetryPlatform from ReportBody", () => {
    type AssertExact<Left, Right> = [Left] extends [Right]
      ? [Right] extends [Left]
        ? true
        : false
      : false
    const eventsMatch: AssertExact<TelemetryEvent, ReportBody["event"]> = true
    const platformsMatch: AssertExact<
      TelemetryPlatform,
      ReportBody["platform"]
    > = true
    expect(eventsMatch).toBe(true)
    expect(platformsMatch).toBe(true)
  })

  it("accepts every generated platform", () => {
    for (const platform of Object.values(ReportBodyPlatform)) {
      expect(
        buildReport(logsOnlyTelemetry(), platform, ReportBodyEvent.api_failed)
      ).not.toBeNull()
    }
  })

  it("classifies every generated event as operational, product or unexpected_error", () => {
    const kindByEvent: Record<
      ReportBodyEvent,
      "operational" | "product" | "unexpected_error"
    > = {
      [ReportBodyEvent.api_failed]: "operational",
      [ReportBodyEvent.auth_failed]: "operational",
      [ReportBodyEvent.network_failed]: "operational",
      [ReportBodyEvent.slow_request]: "operational",
      [ReportBodyEvent.upload_failed]: "operational",
      [ReportBodyEvent.expense_submission_failed]: "product",
      [ReportBodyEvent.onboarding_completed]: "product",
      [ReportBodyEvent.receipt_upload_failed]: "product",
      [ReportBodyEvent.settle_up_started]: "product",
      [ReportBodyEvent.unexpected_error]: "unexpected_error",
    }

    for (const event of Object.values(ReportBodyEvent)) {
      const kind = kindByEvent[event]
      if (kind === "operational") {
        expect(buildReport(logsOnlyTelemetry(), "web", event)).not.toBeNull()
        expect(
          buildReport(posthogTelemetry({ logs: false }), "web", event)
        ).toBeNull()
      } else if (kind === "product") {
        expect(buildReport(otlpTelemetry(), "web", event)).not.toBeNull()
        expect(
          buildReport(posthogTelemetry({ events: false }), "web", event)
        ).toBeNull()
        expect(buildReport(logsOnlyTelemetry(), "web", event)).toBeNull()
      } else {
        expect(buildReport(otlpTelemetry(), "web", event)).not.toBeNull()
        expect(buildReport(posthogTelemetry(), "web", event)).toBeNull()
        expect(
          buildReport(otlpTelemetry({ errors: false }), "web", event)
        ).toBeNull()
      }
    }
  })

  it("keeps auth_failed as the only event for a 401", () => {
    expect(diagnosticEvents("GET", "/v1/me", 401, 10)).toEqual([
      ReportBodyEvent.auth_failed,
    ])
  })
})

describe("replayEligible", () => {
  it("requires PostHog, consent and a session sample below the rate", () => {
    expect(replayEligible(posthogTelemetry(), true, 0)).toBe(true)
    expect(replayEligible(posthogTelemetry(), true, 0.249)).toBe(true)
    expect(replayEligible(posthogTelemetry(), true, 0.25)).toBe(false)
    expect(replayEligible(posthogTelemetry(), true, 0.75)).toBe(false)
    expect(replayEligible(posthogTelemetry(), false, 0)).toBe(false)
    expect(replayEligible(null, true, 0)).toBe(false)
  })

  it("never exceeds the operator rate, including its boundaries", () => {
    expect(replayEligible(posthogTelemetry({ replay_rate: 0 }), true, 0)).toBe(
      false
    )
    expect(
      replayEligible(posthogTelemetry({ replay_rate: 1 }), true, 0.999)
    ).toBe(true)
  })

  it("rejects samples outside [0, 1)", () => {
    for (const sample of [-0.1, 1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(replayEligible(posthogTelemetry(), true, sample)).toBe(false)
    }
  })

  it("fails closed for non-PostHog providers", () => {
    expect(replayEligible(otlpTelemetry({ replay_rate: 0.5 }), true, 0)).toBe(
      false
    )
    expect(replayEligible(logsOnlyTelemetry(), true, 0)).toBe(false)
  })

  it("allows a replay-only PostHog config", () => {
    expect(
      replayEligible(
        posthogTelemetry({ errors: false, events: false, logs: false }),
        true,
        0
      )
    ).toBe(true)
  })
})
