const DEFAULT_API_ORIGIN = "http://localhost:8080"
const DEFAULT_SESSION_COOKIE_SECRET = "dev-session-secret-not-for-production"
const DEFAULT_SESSION_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24 * 7

const parseBoolean = (value: string | undefined, fallback: boolean) => {
  if (value === undefined) {
    return fallback
  }

  return value.toLowerCase() === "true"
}

const parseNumber = (value: string | undefined, fallback: number) => {
  if (!value) {
    return fallback
  }

  const parsedValue = Number(value)
  return Number.isFinite(parsedValue) ? parsedValue : fallback
}

export const env = {
  apiOrigin: process.env.API_ORIGIN ?? DEFAULT_API_ORIGIN,
  localAuthBypass: parseBoolean(process.env.LOCAL_AUTH_BYPASS, false),
  mobileExpoGoRedirects: parseBoolean(
    process.env.MOBILE_EXPO_GO_REDIRECTS,
    false
  ),
  sessionCookieMaxAgeSeconds: parseNumber(
    process.env.SESSION_COOKIE_MAX_AGE_SECONDS,
    DEFAULT_SESSION_COOKIE_MAX_AGE_SECONDS
  ),
  sessionCookieSecret:
    process.env.SESSION_COOKIE_SECRET ?? DEFAULT_SESSION_COOKIE_SECRET,
  sessionCookieSecure: parseBoolean(
    process.env.SESSION_COOKIE_SECURE,
    process.env.NODE_ENV === "production"
  ),
}
