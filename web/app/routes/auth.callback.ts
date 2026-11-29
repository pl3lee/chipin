import type { LoaderFunctionArgs } from "react-router"
import { redirect } from "react-router"

import {
  appendRedirectParams,
  sealHandoffCode,
} from "~/lib/mobile-handoff.server"
import { clearOAuthState, getOAuthState } from "~/lib/oauth-state.server"
import { clearSession, setSessionToken } from "~/lib/session.server"

type SignInFailureCode =
  | "google_auth_failed"
  | "apple_auth_failed"
  | "signup_closed"

const failureCode = (value: string | null): SignInFailureCode => {
  if (value === "signup_closed") {
    return "signup_closed"
  }
  if (value === "apple_auth_failed") {
    return "apple_auth_failed"
  }
  return "google_auth_failed"
}

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const requestUrl = new URL(request.url)
  const error = requestUrl.searchParams.get("error")
  const oauthState = requestUrl.searchParams.get("state")
  const sessionToken = requestUrl.searchParams.get("sessionToken")
  const storedOAuthState = await getOAuthState(request)
  const handoff = storedOAuthState?.mobile ?? null

  if (
    error ||
    !sessionToken ||
    !oauthState ||
    !storedOAuthState ||
    oauthState !== storedOAuthState.value
  ) {
    const headers = new Headers()
    if (!handoff) {
      headers.append("Set-Cookie", await clearSession(request))
    }
    headers.append("Set-Cookie", await clearOAuthState())

    const code = failureCode(error)

    if (handoff) {
      return redirect(
        appendRedirectParams(handoff.redirectUri, [
          ["error", code],
          ["state", handoff.appState],
        ]),
        { headers }
      )
    }

    return redirect(`/?error=${code}`, { headers })
  }

  const headers = new Headers()
  if (!handoff) {
    headers.append("Set-Cookie", await setSessionToken(sessionToken))
  }
  headers.append("Set-Cookie", await clearOAuthState())

  if (handoff) {
    const code = await sealHandoffCode({
      codeChallenge: handoff.codeChallenge,
      sessionToken,
    })

    return redirect(
      appendRedirectParams(handoff.redirectUri, [
        ["code", code],
        ["state", handoff.appState],
      ]),
      { headers }
    )
  }

  return redirect(storedOAuthState.returnTo ?? "/app", { headers })
}
