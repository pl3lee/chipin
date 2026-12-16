import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("~/lib/api.server", () => ({
  completeOnboarding: vi.fn(),
  fetchApi: vi.fn(),
}))

vi.mock("~/lib/auth.server", () => ({
  getOptionalUser: vi.fn(),
  welcomeSkippedFor: vi.fn(),
}))

vi.mock("~/lib/session.server", () => ({
  clearWelcomeSkipped: vi.fn(),
  skipWelcomeFor: vi.fn(),
}))

vi.mock("~/lib/analytics.server", () => ({
  reportServerProductEvent: vi.fn(),
}))

vi.mock("~/lib/current-person.server", () => ({
  writeCurrentPerson: vi.fn(),
}))

vi.mock("~/features/settings/currency-combobox", () => ({
  CurrencyCombobox: () => null,
}))

import { completeOnboarding } from "~/lib/api.server"
import { getOptionalUser } from "~/lib/auth.server"
import { writeCurrentPerson } from "~/lib/current-person.server"
import { clearWelcomeSkipped, skipWelcomeFor } from "~/lib/session.server"
import { action } from "./welcome"

const formRequest = (fields: Record<string, string>) =>
  new Request("http://localhost/welcome", {
    body: new URLSearchParams(fields),
    method: "POST",
  })

const person = (id: string) =>
  ({
    id,
    needs_onboarding: true,
    name: "Ada",
    default_currency: "USD",
  }) as never

const respond = async (fields: Record<string, string>) => {
  try {
    return (await action({ request: formRequest(fields) } as never)) as Response
  } catch (thrown) {
    return thrown as Response
  }
}

describe("welcome action", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(getOptionalUser).mockResolvedValue({
      headers: new Headers(),
      user: person("person-1"),
    })
    vi.mocked(skipWelcomeFor).mockResolvedValue(
      "chipin_welcome_skipped=person-1"
    )
    vi.mocked(clearWelcomeSkipped).mockResolvedValue(
      "chipin_welcome_skipped=; Expires=Thu, 01 Jan 1970 00:00:00 GMT"
    )
    vi.mocked(completeOnboarding).mockResolvedValue({
      ok: true,
      response: new Response(null, { status: 204 }),
      sessionCookie: undefined,
    })
  })

  it("remembers the person and opens the target when the completion fails", async () => {
    vi.mocked(completeOnboarding).mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 503 }),
      sessionCookie: undefined,
    })

    const response = await respond({
      intent: "complete",
      return_to: "/app/groups/0195df03",
    })

    expect(response.status).toBe(302)
    expect(response.headers.get("Location")).toBe("/app/groups/0195df03")
    expect(response.headers.get("Set-Cookie")).toContain(
      "chipin_welcome_skipped=person-1"
    )
    expect(skipWelcomeFor).toHaveBeenCalledWith("person-1")
  })

  it("forgets the cookie once the server takes the completion", async () => {
    const response = await respond({ intent: "complete", return_to: "/app" })

    expect(response.status).toBe(302)
    expect(response.headers.get("Location")).toBe("/app")
    expect(clearWelcomeSkipped).toHaveBeenCalledTimes(1)
    expect(skipWelcomeFor).not.toHaveBeenCalled()
  })

  it("opens the group editor with the cookie ready for the next page load", async () => {
    vi.mocked(completeOnboarding).mockResolvedValue({
      ok: false,
      response: new Response(null, { status: 503 }),
      sessionCookie: undefined,
    })

    const response = await respond({ intent: "group", return_to: "/app" })

    expect(response.headers.get("Location")).toBe("/app/groups/new")
    expect(response.headers.get("Set-Cookie")).toContain(
      "chipin_welcome_skipped=person-1"
    )
  })

  it.each([
    ["0", "/welcome", "aboutSaved"],
    ["1", "/app", "finishSetup"],
  ])("carries the masked-name notice across a save redirect (%s)", async (standalone, path, savedParam) => {
    vi.mocked(writeCurrentPerson).mockResolvedValue({
      ok: true,
      response: new Response(null, {
        headers: { "Chipin-Masked-Fields": "display_name" },
      }),
      sessionCookie: undefined,
    } as never)

    const response = await respond({
      default_currency: "USD",
      intent: "save",
      name: "Profane display name",
      standalone,
    })

    expect(response.status).toBe(302)
    const redirect = new URL(
      response.headers.get("Location") ?? "",
      "http://localhost"
    )
    expect(redirect.pathname).toBe(path)
    expect(redirect.searchParams.get(savedParam)).toBe("1")
    expect(redirect.searchParams.get("maskedName")).toBe("1")
  })

  it("refuses an intent that is not one of its buttons", async () => {
    const response = await respond({ intent: "toString", return_to: "/app" })

    expect(response.status).toBe(400)
    expect(completeOnboarding).not.toHaveBeenCalled()
  })
})
