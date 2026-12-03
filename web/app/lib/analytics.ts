// AnalyticsTarget is where this server sends product analytics and error
// reports, from GET /v1/server. The project token is a public client key.
export type AnalyticsTarget = {
  posthogHost: string
  posthogToken: string
}

// The id a server-side error is reported against: no signed-in person is known
// when a loader, an action or the API fails.
export const SERVER_DISTINCT_ID = "chipin-web"
