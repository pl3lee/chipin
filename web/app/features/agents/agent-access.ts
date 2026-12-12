import type { OAuthClientBody } from "@chipin/core/generated/model"

export const READ_SCOPE = "api.read"
export const WRITE_SCOPE = "api.write"

// UNVERIFIED_CLIENT is shown under every client's host: ChipIn registers a
// client on its word and never checks who wrote it.
export const UNVERIFIED_CLIENT = "Not verified by ChipIn"

const SCOPE_ACCESS: Record<string, string> = {
  [READ_SCOPE]: "See your groups, friends, expenses and balances",
  [WRITE_SCOPE]: "Add and change expenses, payments and groups",
}

// scopeAccess lists what a consent card is asked to allow, in the words the
// person reads, and skips a scope this web app does not know.
export const scopeAccess = (scopes: readonly string[] | null): string[] =>
  (scopes ?? []).flatMap((scope) => SCOPE_ACCESS[scope] ?? [])

export const connectionAccess = (scopes: readonly string[] | null): string =>
  (scopes ?? []).includes(WRITE_SCOPE) ? "Can read and change" : "Can read"

export const clientHost = (client: OAuthClientBody): string | null =>
  client.verified_host

const dateFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

const relativeFormat = new Intl.RelativeTimeFormat("en-US", {
  numeric: "auto",
})

const RELATIVE_STEPS: readonly [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 24 * 60 * 60 * 1000],
  ["month", 30 * 24 * 60 * 60 * 1000],
  ["week", 7 * 24 * 60 * 60 * 1000],
  ["day", 24 * 60 * 60 * 1000],
  ["hour", 60 * 60 * 1000],
  ["minute", 60 * 1000],
]

export const connectedOn = (value: string): string => {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : dateFormat.format(date)
}

// lastUsedLabel is the whole phrase a row shows: "Last used 2 days ago", or
// "Not used yet" for a connection that has made no request since it was
// approved. The two never appear together.
export const lastUsedLabel = (
  value: string | null,
  now = Date.now()
): string => {
  if (!value) {
    return "Not used yet"
  }

  const time = new Date(value).getTime()
  if (Number.isNaN(time)) {
    return "Not used yet"
  }

  const elapsed = now - time
  for (const [unit, size] of RELATIVE_STEPS) {
    if (elapsed >= size) {
      return `Last used ${relativeFormat.format(-Math.round(elapsed / size), unit)}`
    }
  }

  return "Last used just now"
}
