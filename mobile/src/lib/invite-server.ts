import { inviteToken, inviteTokenFromUrl } from "./group-invite"
import { normalizeServerUrl } from "./server-url"

// The server encodes 32 bytes as unpadded base64url.
const ISSUED_INVITE_TOKEN_LENGTH = 43
const PASTED_JOIN_PATH = /^\/join\/([A-Za-z0-9_-]+)\/?$/

export type InviteLinkSession = {
  origin: string | null
  token: string | null
}

export type InviteServerTarget = {
  origin: string
  token: string
}

export type InviteLinkTarget =
  | { kind: "none"; path: string }
  | ({ kind: "server" } & InviteServerTarget)

export type InviteLinkDecision =
  | { kind: "open"; token: string }
  | { kind: "keep-invite"; token: string }
  | { kind: "confirm"; origin: string; token: string }

type LinkParts = {
  base: string
  hash: string
  params: URLSearchParams
}

const splitLink = (link: string): LinkParts => {
  const hashAt = link.indexOf("#")
  const withoutHash = hashAt === -1 ? link : link.slice(0, hashAt)
  const hash = hashAt === -1 ? "" : link.slice(hashAt)
  const queryAt = withoutHash.indexOf("?")
  const base = queryAt === -1 ? withoutHash : withoutHash.slice(0, queryAt)
  const query = queryAt === -1 ? "" : withoutHash.slice(queryAt + 1)

  return { base, hash, params: new URLSearchParams(query) }
}

const joinLink = ({ base, hash, params }: LinkParts): string => {
  const query = params.toString()
  const path = query === "" ? base : `${base}?${query}`
  return `${path}${hash}`
}

const sameOrigin = (current: string, target: string): boolean => {
  try {
    return (
      normalizeServerUrl(current).origin === normalizeServerUrl(target).origin
    )
  } catch {
    return false
  }
}

// A join link may name the server its invite belongs to. Only an address there
// is a target; anything else leaves the link as it is with the parameter gone.
export const inviteLinkTarget = (path: string): InviteLinkTarget => {
  const parts = splitLink(path)
  const requested = parts.params.get("server")
  if (requested === null) {
    return { kind: "none", path }
  }

  const token = inviteTokenFromUrl(parts.base)
  if (token === null) {
    return { kind: "none", path }
  }

  parts.params.delete("server")
  const withoutServer = joinLink(parts)

  try {
    const origin = normalizeServerUrl(requested).origin
    return { kind: "server", origin, token }
  } catch {
    return { kind: "none", path: withoutServer }
  }
}

export const inviteServerHref = (
  target: InviteServerTarget,
  pasted?: string
): string =>
  `/invite-server?origin=${encodeURIComponent(target.origin)}&token=${encodeURIComponent(target.token)}${pasted ? `&pasted=${encodeURIComponent(pasted)}` : ""}`

const TRAILING_WRAPPERS = ".,;:!?\\])}>\"'"

const unwrappedToken = (token: string): string => {
  let candidate = token
  const schemeAt = candidate.search(/https?:\/\/|chipin:\/\//i)
  if (schemeAt > 0) {
    const before = candidate.slice(0, schemeAt)
    if (!before.includes("/") && !before.includes("?")) {
      candidate = candidate.slice(schemeAt)
    }
  }
  candidate = candidate.replace(/^[([{<"']+/, "")
  while (candidate.length > 0) {
    const last = candidate[candidate.length - 1] ?? ""
    if (!TRAILING_WRAPPERS.includes(last)) {
      break
    }
    if (
      (last === ")" && candidate.includes("(")) ||
      (last === "]" && candidate.includes("[")) ||
      (last === "}" && candidate.includes("{"))
    ) {
      break
    }
    candidate = candidate.slice(0, -1)
  }
  return candidate
}

const linkCandidate = (value: string): string => {
  const trimmed = value.trim()
  const tokens = trimmed.split(/\s+/)
  for (const token of tokens) {
    const cleaned = unwrappedToken(token)
    if (cleaned !== "" && splitLink(cleaned).base.includes("/join/")) {
      return cleaned
    }
  }
  return /\s/.test(trimmed) ? "" : unwrappedToken(trimmed)
}

const parsedCandidate = (
  candidate: string
): { origin: string | null; token: string } | null => {
  const { base } = splitLink(candidate)
  if (base.startsWith("/") || base.startsWith("chipin://")) {
    const localPath = base.replace(/^chipin:\/\//, "/")
    const token = PASTED_JOIN_PATH.exec(localPath)?.[1]
    return token ? { origin: null, token } : null
  }
  const bare = inviteToken(base)
  if (bare !== null && base === bare) {
    return { origin: null, token: bare }
  }
  try {
    const { origin } = normalizeServerUrl(base)
    const url = new URL(base.includes("://") ? base : `https://${base}`)
    const token = PASTED_JOIN_PATH.exec(url.pathname)?.[1]
    return token ? { origin, token } : null
  } catch {
    return null
  }
}

export const pastedInvite = (
  value: string,
  { draft = false } = {}
): { origin: string | null; token: string } | null => {
  const candidate = linkCandidate(value)
  const parsed = parsedCandidate(candidate)
  if (
    parsed === null ||
    (draft && parsed.token.length !== ISSUED_INVITE_TOKEN_LENGTH)
  ) {
    return null
  }
  const target = inviteLinkTarget(candidate)
  return target.kind === "server"
    ? { origin: target.origin, token: parsed.token }
    : parsed
}

export const parseInviteServerParams = (params: {
  origin?: string | string[]
  token?: string | string[]
}): InviteServerTarget | null => {
  const { origin, token } = params
  if (typeof origin !== "string" || typeof token !== "string") {
    return null
  }

  const invite = inviteToken(token)
  if (invite === null) {
    return null
  }

  try {
    return { origin: normalizeServerUrl(origin).origin, token: invite }
  } catch {
    return null
  }
}

export const inviteServerTargetFromUrl = (
  url: string | null
): InviteServerTarget | null => {
  if (url === null) {
    return null
  }

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    return null
  }

  const origin =
    parsed.searchParams.get("origin") ?? parsed.searchParams.get("server")
  const token =
    parsed.searchParams.get("token") ?? inviteTokenFromUrl(url) ?? null

  if (origin === null || token === null) {
    return null
  }

  return parseInviteServerParams({ origin, token })
}

export type AccessibleHome = "/" | "/connect" | "/sign-in"

export const accessibleHome = (session: InviteLinkSession): AccessibleHome => {
  if (session.origin === null) {
    return "/connect"
  }
  return session.token === null ? "/sign-in" : "/"
}

export const decideInviteLink = (
  target: InviteServerTarget,
  session: InviteLinkSession
): InviteLinkDecision => {
  if (session.origin !== null && sameOrigin(session.origin, target.origin)) {
    return session.token !== null
      ? { kind: "open", token: target.token }
      : { kind: "keep-invite", token: target.token }
  }

  return { kind: "confirm", origin: target.origin, token: target.token }
}
