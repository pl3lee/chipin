import type { UpdateMeRequestBody } from "@chipin/core/generated/model"
import { fetchApi } from "~/lib/api.server"
import type { CurrentPerson } from "~/lib/current-person"
import { env } from "~/lib/env.server"
import { clearSession, getSessionToken } from "~/lib/session.server"

const JSON_HEADERS = {
  Accept: "application/json",
  "Content-Type": "application/json",
}

export type CurrentPersonLookup = {
  headers: Headers
  person: CurrentPerson | null
}

export type CurrentPersonWrite = {
  ok: boolean
  response: Response
  sessionCookie: string | undefined
}

/** The signed-in person, read from the API with this request's session. */
export const readCurrentPerson = async (
  request: Request
): Promise<CurrentPersonLookup> => {
  const sessionToken = await getSessionToken(request)
  const headers = new Headers()

  // Without LOCAL_AUTH_BYPASS an absent session token means signed out. With it
  // the API authenticates the credential-less request as the local dev person
  // and hands back a session the web app stores as its cookie.
  if (!sessionToken && !env.localAuthBypass) {
    return { headers, person: null }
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
    return { headers, person: null }
  }

  if (!response.ok) {
    throw new Response(await response.text(), {
      headers,
      status: response.status,
      statusText: response.statusText,
    })
  }

  return { headers, person: (await response.json()) as CurrentPerson }
}

/** Saves the person through PATCH /v1/me with this request's session. */
export const writeCurrentPerson = async (
  request: Request,
  update: UpdateMeRequestBody
): Promise<CurrentPersonWrite> => {
  const { response, sessionCookie } = await fetchApi(request, {
    body: JSON.stringify(update),
    headers: JSON_HEADERS,
    method: "PATCH",
    pathname: "/v1/me",
  })

  return { ok: response.ok, response, sessionCookie }
}
