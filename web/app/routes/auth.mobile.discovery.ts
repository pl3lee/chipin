import { env } from "~/lib/env.server"

type DiscoveryBody = {
  service: "chipin"
  signIn: "google" | "local-bypass"
}

export const loader = () => {
  const body: DiscoveryBody = {
    service: "chipin",
    signIn: env.localAuthBypass ? "local-bypass" : "google",
  }

  return new Response(JSON.stringify(body), {
    headers: {
      "Cache-Control": "no-store",
      "Content-Type": "application/json",
    },
    status: 200,
  })
}
