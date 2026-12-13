import type { SignupResponseBody } from "@chipin/core/generated/model"
import type { Telemetry } from "@chipin/core/telemetry"
import { env } from "~/lib/env.server"
import { type AuthProvider, readServerInfo } from "~/lib/server-info.server"

type SignupMode = SignupResponseBody["mode"]

type DiscoveryBody = {
  analytics: { host: string; token: string } | null
  authProviders: AuthProvider[]
  service: "chipin"
  signIn: "google" | "local-bypass"
  signup: SignupMode
  telemetry: Telemetry | null
}

const readSignupMode = async (): Promise<SignupMode> => {
  let body: SignupResponseBody
  try {
    const response = await fetch(`${env.apiOrigin}/v1/auth/signup`, {
      headers: { Accept: "application/json" },
    })
    if (!response.ok) {
      return "open"
    }
    body = (await response.json()) as SignupResponseBody
  } catch {
    return "open"
  }

  return body.mode === "invited" ? "invited" : "open"
}

export const loader = async () => {
  const [signup, serverInfo] = await Promise.all([
    readSignupMode(),
    readServerInfo(),
  ])

  const body: DiscoveryBody = {
    analytics:
      serverInfo.analytics === null
        ? null
        : {
            host: serverInfo.analytics.posthogHost,
            token: serverInfo.analytics.posthogToken,
          },
    authProviders: serverInfo.authProviders,
    service: "chipin",
    signIn: env.localAuthBypass ? "local-bypass" : "google",
    signup,
    telemetry: serverInfo.telemetry,
  }

  return new Response(JSON.stringify(body), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
    status: 200,
  })
}
