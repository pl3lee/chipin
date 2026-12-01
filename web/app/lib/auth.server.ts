import { redirect } from "react-router"

import type { Me } from "~/features/settings/api"
import { completeOnboarding, fetchApi } from "~/lib/api.server"
import { env } from "~/lib/env.server"
import {
  clearSession,
  clearWelcomeSkipped,
  getSessionToken,
  getWelcomeSkipped,
} from "~/lib/session.server"

type UserLookupResult = {
  headers: Headers
  user: Me | null
}

type RequiredUserLookupResult = {
  headers: Headers
  user: Me
}

export const getOptionalUser = async (
  request: Request
): Promise<UserLookupResult> => {
  const sessionToken = await getSessionToken(request)
  const headers = new Headers()

  // Without LOCAL_AUTH_BYPASS an absent session token means signed out. With it
  // the API authenticates the credential-less request as the local dev person
  // and hands back a session the web app stores as its cookie.
  if (!sessionToken && !env.localAuthBypass) {
    return { headers, user: null }
  }

  const { response, sessionCookie } = await fetchApi(request, {
    headers: { Accept: "application/json" },
    method: "GET",
    pathname: "/v1/me",
  })

  if (sessionCookie) {
    headers.append("Set-Cookie", sessionCookie)
  }

  if (response.status === 401) {
    headers.append("Set-Cookie", await clearSession(request))
    return { headers, user: null }
  }

  if (!response.ok) {
    throw new Response(await response.text(), {
      headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  return {
    headers,
    user: (await response.json()) as Me,
  }
}

// welcomeSkippedFor answers whether this browser's cookie belongs to this person.
export const welcomeSkippedFor = async (
  request: Request,
  user: Me
): Promise<boolean> => (await getWelcomeSkipped(request)) === user.id

// requireUser is what every /app screen asks for: a signed-in person who has
// finished the first-run flow. A skipped person is retried once per page load,
// in the layout loader alone: the settings loader also asks, and two retries
// would send the completion twice.
export const requireUser = async (
  request: Request,
  { retryCompletion = false }: { retryCompletion?: boolean } = {}
): Promise<RequiredUserLookupResult> => {
  const result = await getOptionalUser(request)

  if (!result.user) {
    throw redirect("/", { headers: result.headers })
  }

  if (!result.user.needs_onboarding) {
    if ((await getWelcomeSkipped(request)) !== null) {
      result.headers.append("Set-Cookie", await clearWelcomeSkipped())
    }
    return { headers: result.headers, user: result.user }
  }

  if (!(await welcomeSkippedFor(request, result.user))) {
    const url = new URL(request.url)
    const returnTo = `${url.pathname}${url.search}`
    throw redirect(`/welcome?return_to=${encodeURIComponent(returnTo)}`, {
      headers: result.headers,
    })
  }

  if (!retryCompletion) {
    return { headers: result.headers, user: result.user }
  }

  const retried = await completeOnboarding(request)
  if (retried.sessionCookie) {
    result.headers.append("Set-Cookie", retried.sessionCookie)
  }
  if (retried.ok) {
    result.headers.append("Set-Cookie", await clearWelcomeSkipped())
  }

  return { headers: result.headers, user: result.user }
}
