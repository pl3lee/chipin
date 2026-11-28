import { createCookie } from "react-router"

import { env } from "~/lib/env.server"
import type { MobileHandoff } from "~/lib/mobile-handoff.server"
import { parseStoredMobileHandoff } from "~/lib/mobile-handoff.server"
import { safeReturnToPath } from "~/lib/return-to"

const OAUTH_STATE_COOKIE_MAX_AGE_SECONDS = 10 * 60

const oauthStateCookie = createCookie("chipin_oauth_state", {
  httpOnly: true,
  maxAge: OAUTH_STATE_COOKIE_MAX_AGE_SECONDS,
  path: "/",
  sameSite: "lax",
  secrets: [env.sessionCookieSecret],
  secure: env.sessionCookieSecure,
})

export type OAuthState = {
  returnTo: string | null
  value: string
  mobile: MobileHandoff | null
}

type StoredOAuthState = {
  returnTo: string | null
  value: string
  mobile?: MobileHandoff
}

export const createOAuthState = async (
  returnTo?: string | null,
  mobile?: MobileHandoff
) => {
  const value = crypto.randomUUID()
  const safeReturnTo = safeReturnToPath(returnTo)
  const stored: StoredOAuthState = mobile
    ? { mobile, returnTo: safeReturnTo, value }
    : { returnTo: safeReturnTo, value }

  return {
    returnTo: safeReturnTo,
    value,
    mobile: mobile ?? null,
    cookie: await oauthStateCookie.serialize(stored),
  }
}

export const getOAuthState = async (
  request: Request
): Promise<OAuthState | null> => {
  const parsed: unknown = await oauthStateCookie.parse(
    request.headers.get("Cookie")
  )

  // Cookies written before the sign-in flow carried a return path hold the
  // bare state value.
  if (typeof parsed === "string") {
    return parsed.length > 0
      ? { mobile: null, returnTo: null, value: parsed }
      : null
  }

  if (typeof parsed !== "object" || parsed === null) {
    return null
  }

  const { mobile, returnTo, value } = parsed as {
    mobile?: unknown
    returnTo?: unknown
    value?: unknown
  }
  if (typeof value !== "string" || value.length === 0) {
    return null
  }

  return {
    mobile: parseStoredMobileHandoff(mobile),
    returnTo: safeReturnToPath(returnTo),
    value,
  }
}

export const clearOAuthState = async () =>
  oauthStateCookie.serialize("", { maxAge: 0 })
