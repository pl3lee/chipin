// AnalyticsTarget is the legacy PostHog destination from GET /v1/server,
// kept only so mobile discovery can serve older clients. Updated clients
// use the telemetry object from @chipin/core/telemetry exclusively.
export type AnalyticsTarget = {
  posthogHost: string
  posthogToken: string
}

// The id a server-side error is reported against: no signed-in person is known
// when a loader, an action or the API fails.
export const SERVER_DISTINCT_ID = "chipin-web"
