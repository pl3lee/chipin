import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("~/lib/api.server", () => ({ fetchApi: vi.fn() }))
vi.mock("~/lib/session.server", () => ({
  setSessionToken: vi.fn(async (token: string) => `chipin_session=${token}`),
}))

import { fetchApi } from "~/lib/api.server"
import { setSessionToken } from "~/lib/session.server"

const requestWith = (fields: Record<string, string>) => {
  const form = new FormData()
  for (const [key, value] of Object.entries(fields)) form.set(key, value)
  return new Request("http://localhost:5179/auth/email", {
    body: form,
    method: "POST",
  })
}

describe("email sign-in action", () => {
  beforeEach(() => {
    vi.mocked(fetchApi).mockReset()
    vi.mocked(setSessionToken).mockClear()
  })

  it("verifies with the invite and redirects to a safe return target with the session cookie", async () => {
    vi.mocked(fetchApi).mockResolvedValue({
      response: new Response(
        JSON.stringify({ session_token: "email-session" }),
        { status: 200 }
      ),
    } as never)
    const { action } = await import("./auth.email")
    const response = (await action({
      request: requestWith({
        intent: "verify",
        email: "person@example.com",
        code: "123456",
        invite: "invite-token",
        returnTo: "/join/invite-token",
      }),
    } as never)) as Response
    expect(response.status).toBe(302)
    expect(response.headers.get("Location")).toBe("/join/invite-token")
    expect(response.headers.get("Set-Cookie")).toBe(
      "chipin_session=email-session"
    )
    const [, options] = vi.mocked(fetchApi).mock.calls[0] as [
      Request,
      { body: string; pathname: string },
    ]
    expect(options.pathname).toBe("/v1/auth/email/verify")
    expect(JSON.parse(options.body)).toEqual({
      email: "person@example.com",
      code: "123456",
      invite: "invite-token",
    })
    expect(vi.mocked(setSessionToken)).toHaveBeenCalledWith("email-session")
  })
})
