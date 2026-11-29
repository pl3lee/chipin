import type { LoaderFunctionArgs } from "react-router"
import { redirect } from "react-router"

import { createOAuthState } from "~/lib/oauth-state.server"

// Apple posts the authorization response straight to the API (Caddy rewrites
// /api/auth/apple/callback); this route only starts the round trip, so the
// return path and any group invite ride along in the API's one-time state.
export const loader = async ({ request }: LoaderFunctionArgs) => {
  const requestUrl = new URL(request.url)
  const { cookie, value } = await createOAuthState(
    requestUrl.searchParams.get("return_to")
  )

  const nextParams = new URLSearchParams({ web_state: value })
  const invite = requestUrl.searchParams.get("invite")
  if (invite) {
    nextParams.set("invite", invite)
  }

  return redirect(`/v1/auth/apple/start?${nextParams.toString()}`, {
    headers: {
      "Set-Cookie": cookie,
    },
  })
}
