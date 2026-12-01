import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("~/lib/api.server", () => ({ fetchApi: vi.fn() }))

vi.mock("~/lib/server-info.server", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("~/lib/server-info.server")>()
  return { ...actual, readServerInfo: vi.fn() }
})

vi.mock("~/lib/session.server", () => ({
  clearSession: vi.fn(),
  getSession: vi.fn(),
  setSessionToken: vi.fn(async (token: string) => `chipin_session=${token}`),
}))

import { fetchApi } from "~/lib/api.server"
import { readServerInfo } from "~/lib/server-info.server"
import { setSessionToken } from "~/lib/session.server"

const origin = "http://localhost:5179"

const serverInfo = (authProviders: ("apple" | "google" | "review")[]) => ({
  authProviders,
  service: "chipin" as const,
  signupMode: "open" as const,
})

const actionRequest = (
  fields: Record<string, string>,
  requestOrigin = origin
) => {
  const form = new FormData()
  for (const [name, value] of Object.entries(fields)) {
    form.set(name, value)
  }

  return new Request(`${origin}/app-review`, {
    body: form,
    headers: { Origin: requestOrigin },
    method: "POST",
  })
}

const loadRoute = async () => import("./app-review")

const answer = async (status: number, body: unknown = {}) => ({
  response: new Response(JSON.stringify(body), { status }),
})

// A route handler answers with React Router's data object on the server; the
// framework turns it into a response before a browser sees it.
type DataWithInit = { data?: unknown; init?: ResponseInit }

const payload = (value: unknown) => value as DataWithInit

describe("app-review loader", () => {
  beforeEach(() => {
    vi.mocked(readServerInfo).mockResolvedValue(serverInfo(["google"]))
  })

  it("answers not found where the server does not offer the review sign-in", async () => {
    const { loader } = await loadRoute()

    const thrown = await Promise.resolve()
      .then(() => loader({} as never))
      .catch((error: unknown) => error)

    expect(thrown).toBeInstanceOf(Response)
    expect((thrown as Response).status).toBe(404)
  })

  it("keeps the page out of every cache where it is offered", async () => {
    vi.mocked(readServerInfo).mockResolvedValue(
      serverInfo(["google", "review"])
    )
    const { loader } = await loadRoute()

    const response = payload(await loader({} as never))

    expect(response.init?.headers).toMatchObject({
      "Cache-Control": "no-store",
    })
  })
})

describe("app-review action", () => {
  beforeEach(() => {
    vi.mocked(fetchApi).mockReset()
    vi.mocked(setSessionToken).mockClear()
  })

  it("sets the same cookie the provider sign-ins set and opens the app", async () => {
    vi.mocked(fetchApi).mockResolvedValue(
      (await answer(201, { session_token: "review-session" })) as never
    )
    const { action } = await loadRoute()

    const response = (await action({
      request: actionRequest({
        email: "  review@example.com  ",
        password: "app-review-password",
      }),
    } as never)) as Response

    expect(response.status).toBe(302)
    expect(response.headers.get("Location")).toBe("/app")
    expect(response.headers.get("Set-Cookie")).toBe(
      "chipin_session=review-session"
    )
    expect(vi.mocked(setSessionToken)).toHaveBeenCalledWith("review-session")

    const [, options] = vi.mocked(fetchApi).mock.calls[0] as [
      Request,
      { body: string; method: string; pathname: string },
    ]
    expect(options.pathname).toBe("/v1/auth/review/session")
    expect(options.method).toBe("POST")
    expect(JSON.parse(options.body)).toEqual({
      email: "review@example.com",
      password: "app-review-password",
    })
  })

  it("keeps a wrong password on the page in the server words", async () => {
    vi.mocked(fetchApi).mockResolvedValue((await answer(401)) as never)
    const { action } = await loadRoute()

    const response = payload(
      await action({
        request: actionRequest({
          email: "review@example.com",
          password: "wrong",
        }),
      } as never)
    )

    expect(response.init?.status).toBe(401)
    expect(response.data).toEqual({ error: "Wrong email or password." })
    expect(vi.mocked(setSessionToken)).not.toHaveBeenCalled()
  })

  it("says how long the attempt window lasts", async () => {
    vi.mocked(fetchApi).mockResolvedValue((await answer(429)) as never)
    const { action } = await loadRoute()

    const response = payload(
      await action({
        request: actionRequest({
          email: "review@example.com",
          password: "wrong",
        }),
      } as never)
    )

    expect(response.init?.status).toBe(429)
    expect(response.data).toEqual({
      error: "Too many attempts. Try again in 15 minutes.",
    })
  })

  it("refuses a form post from another origin", async () => {
    const { action } = await loadRoute()

    const response = payload(
      await action({
        request: actionRequest(
          { email: "review@example.com", password: "app-review-password" },
          "https://evil.example.com"
        ),
      } as never)
    )

    expect(response.init?.status).toBe(403)
    expect(vi.mocked(fetchApi)).not.toHaveBeenCalled()
  })

  it("asks for both fields before calling the API", async () => {
    const { action } = await loadRoute()

    const response = payload(
      await action({
        request: actionRequest({ email: "  ", password: "" }),
      } as never)
    )

    expect(response.init?.status).toBe(400)
    expect(response.data).toEqual({ error: "Enter the email and password." })
    expect(vi.mocked(fetchApi)).not.toHaveBeenCalled()
  })

  it("reports an answer without a session instead of signing anyone in", async () => {
    vi.mocked(fetchApi).mockResolvedValue((await answer(200, {})) as never)
    const { action } = await loadRoute()

    const response = payload(
      await action({
        request: actionRequest({
          email: "review@example.com",
          password: "app-review-password",
        }),
      } as never)
    )

    expect(response.init?.status).toBe(502)
    expect(response.data).toEqual({ error: "Sign-in failed. Try again." })
  })
})
