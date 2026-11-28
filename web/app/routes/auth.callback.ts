import type { LoaderFunctionArgs } from "react-router"
import { redirect } from "react-router"

import {
  appendRedirectParams,
  sealHandoffCode,
} from "~/lib/mobile-handoff.server"
import { clearOAuthState, getOAuthState } from "~/lib/oauth-state.server"
import { clearSession, setSessionToken } from "~/lib/session.server"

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

    if (handoff) {
      return redirect(
        appendRedirectParams(handoff.redirectUri, [
          ["error", "google_auth_failed"],
          ["state", handoff.appState],
        ]),
        { headers }
      )
    }

    return redirect("/?error=google_auth_failed", { headers })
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
