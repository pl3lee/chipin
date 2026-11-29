import type { LoaderFunctionArgs } from "react-router"
import { redirect } from "react-router"

import { env } from "~/lib/env.server"
import {
  validateAppState,
  validateCodeChallenge,
  validateRedirectUri,
} from "~/lib/mobile-handoff.server"
import { createOAuthState } from "~/lib/oauth-state.server"

const rejected = (reason: string) =>
  new Response(reason, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "text/plain; charset=utf-8",
    },
    status: 400,
  })

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const requestUrl = new URL(request.url)
  const redirectUri = validateRedirectUri(
    requestUrl.searchParams.get("redirect_uri")
  )
  if (!redirectUri.ok) {
    return rejected(redirectUri.reason)
  }

  const appState = validateAppState(requestUrl.searchParams.get("state"))
  if (!appState.ok) {
    return rejected(appState.reason)
  }

  const codeChallenge = validateCodeChallenge(
    requestUrl.searchParams.get("code_challenge"),
    requestUrl.searchParams.get("code_challenge_method")
  )
  if (!codeChallenge.ok) {
    return rejected(codeChallenge.reason)
  }

  if (env.localAuthBypass) {
    return rejected("mobile sign-in needs Google credentials")
  }

  const { cookie, value } = await createOAuthState(null, {
    appState: appState.value,
    codeChallenge: codeChallenge.value,
    redirectUri: redirectUri.value,
  })

  const nextParams = new URLSearchParams({ web_state: value })
  const invite = requestUrl.searchParams.get("invite")
  if (invite) {
    nextParams.set("invite", invite)
  }

  return redirect(`/v1/auth/google/start?${nextParams.toString()}`, {
    headers: {
      "Set-Cookie": cookie,
    },
  })
}
