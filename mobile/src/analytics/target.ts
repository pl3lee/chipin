// AnalyticsTarget is where the connected server sends product analytics and
// error reports: the `analytics` object of its discovery answer, from the
// server's own POSTHOG_PROJECT_TOKEN. The token is a public client key.
export type AnalyticsTarget = {
  host: string
  token: string
}

// SERVER_DISTINCT_ID is what a server-side error is reported against when no
// person is known.
export const SERVER_DISTINCT_ID = "chipin-mobile"

export const parseAnalyticsTarget = (
  value: unknown
): AnalyticsTarget | null => {
  if (typeof value !== "object" || value === null) {
    return null
  }

  const record = value as { host?: unknown; token?: unknown }
  if (
    typeof record.host !== "string" ||
    record.host === "" ||
    typeof record.token !== "string" ||
    record.token === ""
  ) {
    return null
  }

  return { host: record.host, token: record.token }
}
