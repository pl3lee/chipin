import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("~/lib/api.server", () => ({
  completeOnboarding: vi.fn(),
  fetchApi: vi.fn(),
}))

vi.mock("~/lib/env.server", () => ({
  env: { localAuthBypass: false },
}))

vi.mock("~/lib/session.server", () => ({
  clearSession: vi.fn(),
  clearWelcomeSkipped: vi.fn(),
  getSessionToken: vi.fn(),
  getWelcomeSkipped: vi.fn(),
}))

import { completeOnboarding, fetchApi } from "~/lib/api.server"
import {
  clearSession,
  clearWelcomeSkipped,
  getSessionToken,
  getWelcomeSkipped,
} from "~/lib/session.server"

import { requireUser } from "./auth.server"

const request = () => new Request("http://localhost/app/settings")

const person = {
  default_currency: "USD",
  id: "person-1",
  name: "Ada",
  needs_onboarding: true,
}

const ask = async (retryCompletion: boolean) => {
  try {
    return await requireUser(
      request(),
      retryCompletion ? { retryCompletion: true } : {}
    )
  } catch (thrown) {
    return thrown as Response
  }
}

describe("requireUser", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getSessionToken).mockResolvedValue("session-token")
    vi.mocked(getWelcomeSkipped).mockResolvedValue("person-1")
    vi.mocked(clearSession).mockResolvedValue("chipin_session=")
    vi.mocked(clearWelcomeSkipped).mockResolvedValue("chipin_welcome_skipped=")
    vi.mocked(fetchApi).mockResolvedValue({
      response: Response.json(person),
      sessionCookie: undefined,
    } as never)
    vi.mocked(completeOnboarding).mockResolvedValue({
      ok: true,
      response: new Response(null, { status: 204 }),
      sessionCookie: undefined,
    })
  })

  it("leaves the retry to the layout loader", async () => {
    const result = (await ask(false)) as { user: { id: string } }

    expect(result.user.id).toBe("person-1")
    expect(completeOnboarding).not.toHaveBeenCalled()
  })

  it("sends the completion when the layout asks for the retry", async () => {
    const result = (await ask(true)) as { headers: Headers }

    expect(completeOnboarding).toHaveBeenCalledTimes(1)
    expect(result.headers.get("Set-Cookie")).toContain(
      "chipin_welcome_skipped="
    )
  })

  it("keeps the flow open for a person the browser did not skip", async () => {
    vi.mocked(getWelcomeSkipped).mockResolvedValue(null)

    const response = (await ask(true)) as Response

    expect(response.status).toBe(302)
    expect(response.headers.get("Location")).toBe(
      "/welcome?return_to=%2Fapp%2Fsettings"
    )
    expect(completeOnboarding).not.toHaveBeenCalled()
  })
})
