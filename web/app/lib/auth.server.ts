import { redirect } from "react-router"

import { reportServerProductEvent } from "~/lib/analytics.server"
import { completeOnboarding } from "~/lib/api.server"
import type { CurrentPerson } from "~/lib/current-person"
import { readCurrentPerson } from "~/lib/current-person.server"
import { clearWelcomeSkipped, getWelcomeSkipped } from "~/lib/session.server"

type UserLookupResult = {
  headers: Headers
  user: CurrentPerson | null
}

type RequiredUserLookupResult = {
  headers: Headers
  user: CurrentPerson
}

export const getOptionalUser = async (
  request: Request
): Promise<UserLookupResult> => {
  const { headers, person } = await readCurrentPerson(request)

  return { headers, user: person }
}

// welcomeSkippedFor answers whether this browser's cookie belongs to this person.
export const welcomeSkippedFor = async (
  request: Request,
  user: CurrentPerson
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
    await reportServerProductEvent(request, "onboarding_completed")
  }

  return { headers: result.headers, user: result.user }
}
