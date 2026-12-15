import type { OAuthClientBody } from "./generated/model"

export const UNVERIFIED_CLIENT = "Not verified by ChipIn"

export const AGENT_SIGN_IN_INVALID_LINK =
  "This sign-in link cannot be used. Start again from your agent."

export const READ_ACCESS_LINE =
  "See your groups, friends, expenses and balances"
export const WRITE_ACCESS_LINE = "Add and change expenses, payments and groups"

const ACCESS_LINES: Readonly<Record<string, string>> = {
  "api.read": READ_ACCESS_LINE,
  "api.write": WRITE_ACCESS_LINE,
}

const SCOPE_ORDER = ["api.read", "api.write"] as const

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

export const clientHost = (
  client: Pick<OAuthClientBody, "verified_host">
): string | null => {
  const host = client.verified_host?.trim()
  return host ? host : null
}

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

const ago = (value: number, unit: string): string =>
  value === 1 ? `1 ${unit} ago` : `${value} ${unit}s ago`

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
    return `Last used ${ago(Math.floor(elapsed / MINUTE), "minute")}`
  }
  if (elapsed < DAY) {
    return `Last used ${ago(Math.floor(elapsed / HOUR), "hour")}`
  }
  if (elapsed < 7 * DAY) {
    return `Last used ${ago(Math.floor(elapsed / DAY), "day")}`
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
