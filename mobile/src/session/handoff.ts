export type BrowserSignInProvider = "google" | "apple"

export const browserSignInRedirectPath = "sign-in"

export type BrowserSignInStart = {
  codeChallenge: string
  invite: string | null
  redirectUri: string
  state: string
}

// The browser handoff both providers use where there is no native sheet: the
// web app keeps the PKCE challenge and the app state in its one-time cookie and
// forwards to the provider's own start, so the provider only decides which
// sign-in the person sees.
export const browserSignInStartUrl = (
  origin: string,
  provider: BrowserSignInProvider,
  start: BrowserSignInStart
): string => {
  const startUrl = new URL("/auth/mobile/start", origin)
  startUrl.searchParams.set("provider", provider)
  startUrl.searchParams.set("redirect_uri", start.redirectUri)
  startUrl.searchParams.set("state", start.state)
  startUrl.searchParams.set("code_challenge", start.codeChallenge)
  startUrl.searchParams.set("code_challenge_method", "S256")
  if (start.invite) {
    startUrl.searchParams.set("invite", start.invite)
  }

  return startUrl.toString()
}
