import { afterEach, describe, expect, it, vi } from "vitest"

import {
  fetchLocalBypassToken,
  REVIEW_RATE_LIMITED_MESSAGE,
  requestReviewSession,
  WRONG_REVIEW_CREDENTIALS_MESSAGE,
} from "./api"

type FetchArgs = [input: RequestInfo | URL, init?: RequestInit]

const stubFetch = (mocked: ReturnType<typeof vi.fn<typeof fetch>>): void => {
  vi.stubGlobal("fetch", mocked)
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("requestReviewSession", () => {
  it("posts the email and password and returns the session token", async () => {
    const mocked = vi.fn<typeof fetch>(
      async () =>
        new Response(JSON.stringify({ session_token: "review-token" }), {
          status: 200,
        })
    )
    stubFetch(mocked)

    await expect(
      requestReviewSession(
        "https://chipin.example.com",
        "review@example.com",
        "review password"
      )
    ).resolves.toBe("review-token")

    const call = mocked.mock.calls.at(0) as FetchArgs | undefined
    expect(call?.[0]).toBe("https://chipin.example.com/v1/auth/review/session")
    expect(call?.[1]?.method).toBe("POST")
    expect(JSON.parse(String(call?.[1]?.body))).toEqual({
      email: "review@example.com",
      password: "review password",
    })
  })

  it("says a wrong email or password in the server's words", async () => {
    stubFetch(
      vi.fn<typeof fetch>(async () => new Response("{}", { status: 401 }))
    )

    await expect(
      requestReviewSession("https://chipin.example.com", "a@b.com", "wrong")
    ).rejects.toThrow(WRONG_REVIEW_CREDENTIALS_MESSAGE)
    expect(WRONG_REVIEW_CREDENTIALS_MESSAGE).toBe("Wrong email or password.")
  })

  it("says how long the attempt window lasts", async () => {
    stubFetch(
      vi.fn<typeof fetch>(async () => new Response("{}", { status: 429 }))
    )

    await expect(
      requestReviewSession("https://chipin.example.com", "a@b.com", "wrong")
    ).rejects.toThrow(REVIEW_RATE_LIMITED_MESSAGE)
    expect(REVIEW_RATE_LIMITED_MESSAGE).toBe(
      "Too many attempts. Try again in 15 minutes."
    )
  })

  it("reports any other refusal as a failed sign-in", async () => {
    stubFetch(
      vi.fn<typeof fetch>(async () => new Response("{}", { status: 500 }))
    )

    await expect(
      requestReviewSession("https://chipin.example.com", "a@b.com", "password")
    ).rejects.toThrow("Sign-in failed. Try again.")
  })

  it("reports a server that answers without a session", async () => {
    stubFetch(
      vi.fn<typeof fetch>(
        async () => new Response(JSON.stringify({}), { status: 200 })
      )
    )

    await expect(
      requestReviewSession("https://chipin.example.com", "a@b.com", "password")
    ).rejects.toThrow("That server did not return a session. Try again.")
  })
})

describe("fetchLocalBypassToken", () => {
  it("asks for a session without the http cache, which drops the header", async () => {
    const mocked = vi.fn<typeof fetch>(async () => {
      const response = new Response(JSON.stringify({ id: "p1" }), {
        headers: { Authorization: "Bearer token-123" },
      })
      return response
    })
    stubFetch(mocked)

    await expect(fetchLocalBypassToken("http://127.0.0.1:15173")).resolves.toBe(
      "token-123"
    )

    const call = mocked.mock.calls.at(0) as FetchArgs | undefined
    expect(call?.[1]?.cache).toBe("no-store")
    expect(call?.[1]?.credentials).toBe("omit")
  })

  it("reports a server that answers without a session", async () => {
    stubFetch(
      vi.fn<typeof fetch>(async () => new Response("{}", { status: 200 }))
    )

    await expect(
      fetchLocalBypassToken("http://127.0.0.1:15173")
    ).rejects.toThrow("That server did not issue a session. Try again.")
  })
})
