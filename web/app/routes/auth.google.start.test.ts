import { afterEach, describe, expect, it, vi } from "vitest"

const loadLoader = async (localAuthBypass: string) => {
  vi.resetModules()
  vi.stubEnv("LOCAL_AUTH_BYPASS", localAuthBypass)

  const { loader } = await import("./auth.google.start")
  return loader
}

const startRequest = (returnTo: string) =>
  new Request(
    `http://localhost:5179/auth/google/start?return_to=${encodeURIComponent(returnTo)}`
  )

const redirectFrom = async (
  localAuthBypass: string,
  returnTo: string
): Promise<Response> => {
  const loader = await loadLoader(localAuthBypass)
  return (await loader({
    request: startRequest(returnTo),
  } as never)) as Response
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("auth/google/start without LOCAL_AUTH_BYPASS", () => {
  it("carries a group invite into the API's Google flow", async () => {
    const loader = await loadLoader("false")
    const response = (await loader({
      request: new Request(
        "http://localhost:5179/auth/google/start?return_to=%2Fjoin%2Finvite-token&invite=invite-token"
      ),
    } as never)) as Response

    const location = response.headers.get("Location") ?? ""
    const search = new URL(location, "http://localhost:5179").searchParams
    expect(location.startsWith("/v1/auth/google/start?")).toBe(true)
    expect(search.get("invite")).toBe("invite-token")
    expect(response.headers.get("Set-Cookie")).toContain("chipin_oauth_state")
  })

  it("sends the caller through the API's Google flow", async () => {
    const response = await redirectFrom(
      "false",
      "/claim?claim_attempt_token=cla_1"
    )

    const location = response.headers.get("Location") ?? ""
    expect(location.startsWith("/v1/auth/google/start?")).toBe(true)
    expect(
      new URL(location, "http://localhost:5179").searchParams.get("web_state")
    ).toBeTruthy()
    expect(response.headers.get("Set-Cookie")).toContain("chipin_oauth_state")
  })
})

describe("auth/google/start with LOCAL_AUTH_BYPASS", () => {
  it("goes straight to the claim page the agent asked for", async () => {
    const response = await redirectFrom(
      "true",
      "/claim?claim_attempt_token=cla_1"
    )

    expect(response.headers.get("Location")).toBe(
      "/claim?claim_attempt_token=cla_1"
    )
    expect(response.headers.get("Set-Cookie")).toBeNull()
  })

  it("falls back to the app without a return_to", async () => {
    const loader = await loadLoader("true")
    const response = (await loader({
      request: new Request("http://localhost:5179/auth/google/start"),
    } as never)) as Response

    expect(response.headers.get("Location")).toBe("/app")
  })

  it("refuses to bounce to another site", async () => {
    const response = await redirectFrom(
      "true",
      "https://evil.example.com/steal"
    )

    expect(response.headers.get("Location")).toBe("/app")
  })
})
