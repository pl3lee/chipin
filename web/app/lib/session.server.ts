import { createCookie, createCookieSessionStorage } from "react-router"

import { env } from "~/lib/env.server"

const SESSION_KEY = "sessionToken"
const WELCOME_SKIPPED_COOKIE = "chipin_welcome_skipped"

const sessionStorage = createCookieSessionStorage({
  cookie: {
    httpOnly: true,
    maxAge: env.sessionCookieMaxAgeSeconds,
    name: "chipin_session",
    path: "/",
    sameSite: "lax",
    secrets: [env.sessionCookieSecret],
    secure: env.sessionCookieSecure,
  },
})

// The person who left the flow while its completion was unreachable.
const welcomeSkipped = createCookie(WELCOME_SKIPPED_COOKIE, {
  httpOnly: true,
  path: "/",
  sameSite: "lax",
  secrets: [env.sessionCookieSecret],
  secure: env.sessionCookieSecure,
})

const getSession = async (request: Request) =>
  sessionStorage.getSession(request.headers.get("Cookie"))

export const getSessionToken = async (request: Request) => {
  const session = await getSession(request)
  const sessionToken = session.get(SESSION_KEY)

  return typeof sessionToken === "string" && sessionToken.length > 0
    ? sessionToken
    : null
}

export const setSessionToken = async (sessionToken: string) => {
  const session = await sessionStorage.getSession()
  session.set(SESSION_KEY, sessionToken)
  return sessionStorage.commitSession(session)
}

export const clearSession = async (request: Request) => {
  const session = await getSession(request)
  return sessionStorage.destroySession(session)
}

export const getWelcomeSkipped = async (
  request: Request
): Promise<string | null> => {
  const personId: unknown = await welcomeSkipped.parse(
    request.headers.get("Cookie")
  )

  return typeof personId === "string" && personId !== "" ? personId : null
}

export const skipWelcomeFor = (personId: string) =>
  welcomeSkipped.serialize(personId)

export const clearWelcomeSkipped = () =>
  welcomeSkipped.serialize("", { expires: new Date(0) })
