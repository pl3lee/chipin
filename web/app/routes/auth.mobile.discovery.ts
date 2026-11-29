import { env } from "~/lib/env.server"

type DiscoveryBody = {
  service: "chipin"
  signIn: "google" | "local-bypass"
  signup: SignupMode
}

type SignupMode = "open" | "invited"

type SignupBody = {
  mode?: unknown
}

const readSignupMode = async (): Promise<SignupMode> => {
  let body: SignupBody
  try {
    const response = await fetch(`${env.apiOrigin}/v1/auth/signup`, {
      headers: { Accept: "application/json" },
    })
    if (!response.ok) {
      return "open"
    }
    body = (await response.json()) as SignupBody
  } catch {
    // A server older than the sign-up rule has no such route and lets anyone
    // sign up.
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
