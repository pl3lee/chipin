export type AppPlatform = "ios" | "android"

export const APP_STORE_ID = "6842276306"
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`

const INVITE_TOKEN = /^[A-Za-z0-9_-]+$/
const APPLE_MOBILE = /iPhone|iPod|iPad/
const ANDROID = /Android/

export const isInviteToken = (
  value: string | null | undefined
): value is string => typeof value === "string" && INVITE_TOKEN.test(value)

// iPadOS reports a "Macintosh" user agent, so touch support is the only signal
// that tells an iPad from a Mac.
export const detectAppPlatform = (
  userAgent: string,
  maxTouchPoints: number
): AppPlatform | null => {
  if (ANDROID.test(userAgent)) {
    return "android"
  }

  if (APPLE_MOBILE.test(userAgent)) {
    return "ios"
  }

  if (userAgent.includes("Macintosh") && maxTouchPoints > 1) {
    return "ios"
  }

  return null
}

export const inviteAppLink = (token: string, origin: string): string =>
  `chipin://join/${token}?server=${encodeURIComponent(origin)}`
