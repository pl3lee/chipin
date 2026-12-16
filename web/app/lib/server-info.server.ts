import { parseTelemetry, type Telemetry } from "@chipin/core/telemetry"

import type { AnalyticsTarget } from "~/lib/analytics"
import { env } from "~/lib/env.server"

// AuthProvider is a sign-in method this server offers, from GET /v1/server.
export type AuthProvider = "apple" | "email" | "google" | "review"

export type ServerInfo = {
  analytics: AnalyticsTarget | null
  authProviders: AuthProvider[]
  service: "chipin"
  signupMode: "invited" | "open"
  telemetry: Telemetry | null
}

// An older API without /v1/server still signs people in with Google, so that is
// the only provider and the only analytics target a failed lookup claims: none.
const FALLBACK_SERVER_INFO: ServerInfo = {
  analytics: null,
  authProviders: ["google"],
  service: "chipin",
  signupMode: "open",
  telemetry: null,
}

const parseAnalytics = (value: unknown): AnalyticsTarget | null => {
  if (typeof value !== "object" || value === null) {
    return null
  }

  const record = value as { posthog_host?: unknown; posthog_token?: unknown }
  if (
    typeof record.posthog_host !== "string" ||
    record.posthog_host === "" ||
    typeof record.posthog_token !== "string" ||
    record.posthog_token === ""
  ) {
    return null
  }

  return {
    posthogHost: record.posthog_host,
    posthogToken: record.posthog_token,
  }
}

const authProvider = (value: string): AuthProvider | null => {
  if (
    value === "google" ||
    value === "apple" ||
    value === "review" ||
    value === "email"
  ) {
    return value
  }

  return null
}

const parseServerInfo = (data: unknown): ServerInfo | null => {
  if (typeof data !== "object" || data === null) {
    return null
  }

  const record = data as {
    analytics?: unknown
    auth_providers?: unknown
    service?: unknown
    signup_mode?: unknown
    telemetry?: unknown
  }
  if (record.service !== "chipin" || !Array.isArray(record.auth_providers)) {
    return null
  }

  const authProviders = record.auth_providers.flatMap((entry) =>
    typeof entry === "string"
      ? [authProvider(entry)].filter(
          (provider): provider is AuthProvider => provider !== null
        )
      : []
  )

  return {
    analytics: parseAnalytics(record.analytics),
    authProviders,
    service: "chipin",
    signupMode: record.signup_mode === "invited" ? "invited" : "open",
    telemetry: parseTelemetry(record.telemetry),
  }
}

// The root loader asks for this on every document, including the public policy
// pages, so a stalled API must not hold a page hostage: past the deadline the
// answer is the fallback, with analytics off and Google as the only provider.
const SERVER_INFO_TIMEOUT_MS = 3000

export const readServerInfo = async (): Promise<ServerInfo> => {
  try {
    const response = await fetch(`${env.apiOrigin}/v1/server`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(SERVER_INFO_TIMEOUT_MS),
    })
    if (!response.ok) {
      return FALLBACK_SERVER_INFO
    }

    return parseServerInfo(await response.json()) ?? FALLBACK_SERVER_INFO
  } catch {
    return FALLBACK_SERVER_INFO
  }
}

export const offersAuthProvider = (
  serverInfo: ServerInfo,
  provider: AuthProvider
): boolean => serverInfo.authProviders.includes(provider)
