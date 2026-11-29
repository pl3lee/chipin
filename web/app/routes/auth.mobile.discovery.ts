import type { SignupResponseBody } from "~/generated/api/model"
import { env } from "~/lib/env.server"

type SignupMode = SignupResponseBody["mode"]

type DiscoveryBody = {
  service: "chipin"
  signIn: "google" | "local-bypass"
  signup: SignupMode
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
  const body: DiscoveryBody = {
    service: "chipin",
    signIn: env.localAuthBypass ? "local-bypass" : "google",
    signup: await readSignupMode(),
  }

  return new Response(JSON.stringify(body), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
    status: 200,
  })
}
