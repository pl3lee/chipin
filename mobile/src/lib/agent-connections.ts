import type { OAuthClientBody } from "@chipin/core/generated/model"

import { pluralize } from "./plural"

export const READ_ACCESS_LINE =
  "See your groups, friends, expenses and balances"
export const WRITE_ACCESS_LINE = "Add and change expenses, payments and groups"

const ACCESS_LINES: Readonly<Record<string, string>> = {
  "api.read": READ_ACCESS_LINE,
  "api.write": WRITE_ACCESS_LINE,
}

const SCOPE_ORDER = ["api.read", "api.write"] as const

// The access list reads the same on the consent card, the approval sheet and a
// connection row, in the order the consent page shows it.
export const scopeAccessLines = (
  scopes: readonly string[] | null
): string[] => {
  const held = new Set(scopes ?? [])
  return SCOPE_ORDER.flatMap((scope) => {
    const line = ACCESS_LINES[scope]
    return held.has(scope) && line !== undefined ? [line] : []
  })
}

export const connectionAccessLabel = (
  scopes: readonly string[] | null
): string =>
  (scopes ?? []).includes("api.write") ? "Can read and change" : "Can read"

const hostOf = (value: string | null): string => {
  const match = /^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i.exec(value?.trim() ?? "")
  return match?.[1] ?? ""
}

// A client names a host in one of two ways: a metadata document URL, or the
// redirect URI it registered. The server resolves both into verified_host; the
// URI is the fallback for a client whose host it could not name.
export const clientHost = (client: OAuthClientBody): string =>
  client.verified_host?.trim() || hostOf(client.uri)

const dateFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
})

const asDate = (value: string | null): Date | null => {
  if (value === null || value.trim() === "") {
    return null
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

export const connectedDateLabel = (createdAt: string): string => {
  const date = asDate(createdAt)
  return date === null ? "" : `Connected ${dateFormat.format(date)}`
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

export const lastUsedLabel = (
  lastUsedAt: string | null,
  now: Date = new Date()
): string => {
  const date = asDate(lastUsedAt)
  if (date === null) {
    return "Not used yet"
  }

  const elapsed = now.getTime() - date.getTime()
  if (elapsed < MINUTE) {
    return "Last used just now"
  }
  if (elapsed < HOUR) {
    return `Last used ${pluralize(Math.floor(elapsed / MINUTE), "minute")} ago`
  }
  if (elapsed < DAY) {
    return `Last used ${pluralize(Math.floor(elapsed / HOUR), "hour")} ago`
  }
  if (elapsed < 7 * DAY) {
    return `Last used ${pluralize(Math.floor(elapsed / DAY), "day")} ago`
  }

  return `Last used ${dateFormat.format(date)}`
}

export const connectionMeta = (
  createdAt: string,
  lastUsedAt: string | null,
  now: Date = new Date()
): string => {
  const connected = connectedDateLabel(createdAt)
  const lastUsed = lastUsedLabel(lastUsedAt, now)
  if (connected === "") {
    return lastUsed
  }

  return `${connected} · ${lastUsed}`
}
