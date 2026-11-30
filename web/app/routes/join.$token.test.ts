import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("~/lib/auth.server", () => ({
  getOptionalUser: vi.fn(),
}))

import { getOptionalUser } from "~/lib/auth.server"

const loadLoader = async () => {
  const { loader } = await import("./join.$token")
  return loader
}

describe("join/:token", () => {
  beforeEach(() => {
    vi.mocked(getOptionalUser).mockResolvedValue({
      headers: new Headers(),
      user: null,
    })
  })

  it("sends a signed-out invitee to the provider choice, keeping the invite", async () => {
    const loader = await loadLoader()
    const response = await loader({
      params: { token: "invite-token" },
      request: new Request(
        "http://localhost:5179/join/invite-token?from=email"
      ),
    } as never).catch((error: unknown) => error)

    expect(response).toBeInstanceOf(Response)
    const redirect = response as Response
    expect(redirect.status).toBe(302)
    expect(redirect.headers.get("Location")).toBe(
      "/?return_to=%2Fjoin%2Finvite-token%3Ffrom%3Demail&invite=invite-token"
    )
  })
})
