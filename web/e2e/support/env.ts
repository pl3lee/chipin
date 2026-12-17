const read = (name: string, fallback: string) => {
  const value = process.env[name]
  return value && value.length > 0 ? value : fallback
}

const portUrl = (portName: string, fallbackPort: string) =>
  `http://127.0.0.1:${read(portName, fallbackPort)}`

export const e2eEnv = {
  apiUrl: read("E2E_API_URL", portUrl("E2E_API_PORT", "18080")),
  authSecret: read("E2E_AUTH_SECRET", "chipin-e2e-auth-secret"),
  invitedApiUrl: read(
    "E2E_INVITED_API_URL",
    portUrl("E2E_INVITED_API_PORT", "18081")
  ),
  invitedEmail: read("E2E_INVITED_EMAIL", "invited@example.com"),
  mailpitUrl: read(
    "E2E_MAILPIT_URL",
    portUrl("E2E_MAILPIT_HTTP_PORT", "18025")
  ),
  repoRoot: new URL("../../../", import.meta.url).pathname.replace(/\/$/, ""),
  reviewEmail: read("E2E_REVIEW_EMAIL", "review@example.com"),
  reviewCode: read("E2E_REVIEW_CODE", "424242"),
  sessionSecret: read("E2E_SESSION_SECRET", "chipin-e2e-session-secret"),
  signedOutWebUrl: read(
    "E2E_SIGNED_OUT_WEB_URL",
    portUrl("E2E_SIGNED_OUT_WEB_PORT", "15174")
  ),
  webUrl: read("E2E_WEB_URL", portUrl("E2E_WEB_PORT", "15173")),
}

export const harnessCommand = (script: string) =>
  `${e2eEnv.repoRoot}/e2e/${script}`
