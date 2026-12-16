import { beforeEach, describe, expect, it, vi } from "vitest"

const readServerInfo = vi.hoisted(() => vi.fn())
vi.mock("~/lib/server-info.server", () => ({
  readServerInfo,
  offersAuthProvider: (info: { authProviders: string[] }, provider: string) =>
    info.authProviders.includes(provider),
}))
beforeEach(() =>
  readServerInfo.mockResolvedValue({ authProviders: ["google", "apple"] })
)

const appSearch = () =>
  new URLSearchParams({
    code_challenge: "a".repeat(43),
    code_challenge_method: "S256",
    redirect_uri: "chipin://auth",
    state: "app-state",
  })

const start = async (
  overrides: Record<string, string | null> = {}
): Promise<Response> => {
  const { loader } = await import("./auth.mobile.start")
  const search = appSearch()
  for (const [key, value] of Object.entries(overrides)) {
    if (value === null) {
      search.delete(key)
    } else {
      search.set(key, value)
    }
  }

  return (await loader({
    request: new Request(
      `http://localhost:5179/auth/mobile/start?${search.toString()}`
    ),
  } as never)) as Response
}

const locationOf = (response: Response): URL =>
  new URL(response.headers.get("Location") ?? "", "http://localhost:5179")

describe("auth/mobile/start", () => {
  it("starts Google for app builds that send no provider", async () => {
    const response = await start()

    const location = locationOf(response)
    expect(location.pathname).toBe("/v1/auth/google/start")
    expect(location.searchParams.get("web_state")).toBeTruthy()
    expect(location.searchParams.get("invite")).toBeNull()
    expect(response.headers.get("Set-Cookie")).toContain("chipin_oauth_state")
  })

  it("returns 404 when the server does not offer Google", async () => {
    readServerInfo.mockResolvedValue({ authProviders: ["email"] })
    expect((await start()).status).toBe(404)
  })

  it("starts Apple when the app asks for it and carries the invite", async () => {
    const response = await start({ invite: "invite-token", provider: "apple" })

    const location = locationOf(response)
    expect(location.pathname).toBe("/v1/auth/apple/start")
    expect(location.searchParams.get("web_state")).toBeTruthy()
    expect(location.searchParams.get("invite")).toBe("invite-token")
    expect(response.headers.get("Set-Cookie")).toContain("chipin_oauth_state")
  })

  it("starts Google when the app names it", async () => {
    const response = await start({ provider: "google" })

    expect(locationOf(response).pathname).toBe("/v1/auth/google/start")
  })

  it("refuses a provider the server cannot start", async () => {
    const response = await start({ provider: "github" })

    expect(response.status).toBe(400)
    expect(response.headers.get("Location")).toBeNull()
  })
})
