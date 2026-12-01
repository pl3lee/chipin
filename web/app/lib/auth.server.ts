import { redirect } from "react-router"

import type { Me } from "~/features/settings/api"
import { fetchApi } from "~/lib/api.server"
import { env } from "~/lib/env.server"
import { clearSession, getSessionToken } from "~/lib/session.server"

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

// requireUser is what every /app screen asks for: a signed-in person who has
// finished the first-run flow. A person who has not is sent to /welcome with the
// page they asked for, so finishing the flow returns them to it.
export const requireUser = async (
  request: Request
): Promise<RequiredUserLookupResult> => {
  const result = await getOptionalUser(request)

  if (!result.user) {
    throw redirect("/", { headers: result.headers })
  }

  if (result.user.needs_onboarding) {
    const url = new URL(request.url)
    const returnTo = `${url.pathname}${url.search}`
    throw redirect(`/welcome?return_to=${encodeURIComponent(returnTo)}`, {
      headers: result.headers,
    })
  }

  return {
    headers: result.headers,
    user: result.user,
  }
}
