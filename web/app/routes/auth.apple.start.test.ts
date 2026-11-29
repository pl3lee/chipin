import { describe, expect, it } from "vitest"

const loadLoader = async () => {
  const { loader } = await import("./auth.apple.start")
  return loader
}

const redirectFrom = async (search: string): Promise<Response> => {
  const loader = await loadLoader()
  return (await loader({
    request: new Request(`http://localhost:5179/auth/apple/start${search}`),
  } as never)) as Response
}

describe("auth/apple/start", () => {
  it("sends the caller through the API's Apple flow with a state cookie", async () => {
    const response = await redirectFrom("?return_to=%2Fapp")

    const location = response.headers.get("Location") ?? ""
    expect(location.startsWith("/v1/auth/apple/start?")).toBe(true)
    expect(
      new URL(location, "http://localhost:5179").searchParams.get("web_state")
    ).toBeTruthy()
    expect(response.headers.get("Set-Cookie")).toContain("chipin_oauth_state")
  })

  it("carries a group invite into the API's Apple flow", async () => {
    const response = await redirectFrom(
      "?return_to=%2Fjoin%2Finvite-token&invite=invite-token"
    )

    const location = response.headers.get("Location") ?? ""
    const search = new URL(location, "http://localhost:5179").searchParams
    expect(search.get("invite")).toBe("invite-token")
    expect(search.get("web_state")).toBeTruthy()
  })
})
