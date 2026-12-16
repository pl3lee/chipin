import { expect, test } from "@playwright/test"

import { seededGroup } from "./support/app"
import { e2eEnv } from "./support/env"
import {
  apiJsonAs,
  hasWelcomeSkipped,
  resetSeed,
  setWelcomeSkipped,
  signInAs,
} from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

// A test sign-in leaves an existing person's onboarding state alone, so every
// run asks for people no earlier run made.
const run = Date.now().toString(36)
const personEmail = (name: string) => `${name}-${run}@example.com`

const invitePath = async (groupName: string) => {
  const group = await seededGroup(groupName)
  return new URL(group.invite_url, "http://127.0.0.1").pathname
}

const aboutHeading = (page: import("@playwright/test").Page) =>
  page.getByRole("heading", { level: 1, name: "About you" })

const startHeading = (page: import("@playwright/test").Page) =>
  page.getByRole("heading", { level: 1, name: "Start with something" })

test.describe("first-run onboarding", () => {
  test("sends a new person from /app to the introduction", async ({
    browser,
  }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-new"),
      "New Person",
      { needsOnboarding: true }
    )

    await person.page.goto("/app")

    await expect(person.page).toHaveURL(/\/welcome\?return_to=%2Fapp$/)
    await expect(aboutHeading(person.page)).toBeVisible()
    await expect(
      person.page.getByText(
        "The name on your expenses, and the currency new groups start in."
      )
    ).toBeVisible()
    await expect(
      person.page.getByText("You can change these in Settings.")
    ).toBeVisible()
    await person.context.close()
  })

  test("returns a deep link after Continue and Look around", async ({
    browser,
  }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-deep"),
      "Deep Link",
      { needsOnboarding: true }
    )
    const group = await apiJsonAs<{ id: string }>(person.token, "/v1/groups", {
      body: JSON.stringify({
        default_currency: "USD",
        kind: "home",
        members: [],
        name: "Deep link flat",
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
    const deepLink = `/app/groups/${group.id}?tab=expenses`

    await person.page.goto(deepLink)
    await expect(person.page).toHaveURL(
      new RegExp(`/welcome\\?return_to=${encodeURIComponent(deepLink)}`)
    )

    await person.page.getByLabel("Name").fill("Deep Linked")
    await person.page.getByRole("button", { name: "Continue" }).click()

    await expect(startHeading(person.page)).toBeVisible()
    await person.page.getByRole("button", { name: /Look around/ }).click()

    await expect(person.page).toHaveURL(deepLink)
    await expect(
      person.page.getByRole("heading", { level: 1, name: "Deep link flat" })
    ).toBeVisible()

    const me = await apiJsonAs<{ name: string; needs_onboarding: boolean }>(
      person.token,
      "/v1/me"
    )
    expect(me.name).toBe("Deep Linked")
    expect(me.needs_onboarding).toBe(false)
    await person.context.close()
  })

  test("skips the whole flow from the first step", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-skip"),
      "Skip Person",
      { needsOnboarding: true }
    )

    await person.page.goto("/app")
    await person.page.getByRole("button", { name: "Skip" }).click()

    await expect(person.page).toHaveURL(`${e2eEnv.webUrl}/app`)
    await expect(
      person.page.getByRole("button", { name: /^Account:/ })
    ).toBeVisible()

    // Skipping About you leaves the finish-setting-up card on Home.
    await expect(
      person.page.getByRole("heading", { name: "Finish setting up" })
    ).toBeVisible()
    await expect(
      person.page.getByText("Add your name and default currency.")
    ).toBeVisible()
    await person.page.getByRole("link", { name: "Finish setting up" }).click()
    await expect(aboutHeading(person.page)).toBeVisible()
    await person.page.getByLabel("Name").fill("Skip Finished")
    await person.page.getByRole("button", { name: "Continue" }).click()
    await expect(person.page).toHaveURL(`${e2eEnv.webUrl}/app`)
    await expect(
      person.page.getByRole("heading", { name: "Finish setting up" })
    ).toHaveCount(0)
    await person.context.close()
  })

  test("starts a group from the last step", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-group"),
      "Group Starter",
      { needsOnboarding: true }
    )

    await person.page.goto("/app")
    await person.page.getByRole("button", { name: "Skip" }).click()
    await expect(
      person.page.getByRole("button", { name: /^Account:/ })
    ).toBeVisible()

    // The flow is finished, so its page is no longer a destination.
    await person.page.goto("/welcome")
    await expect(person.page).toHaveURL(`${e2eEnv.webUrl}/app`)

    await person.context.close()
  })

  test("opens the friend form from the last step", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-friend"),
      "Friend Starter",
      { needsOnboarding: true }
    )

    await person.page.goto("/app")
    await person.page.getByRole("button", { name: "Continue" }).click()
    await expect(startHeading(person.page)).toBeVisible()
    await person.page.getByRole("button", { name: /Add a friend/ }).click()
    const form = person.page.getByRole("dialog", { name: "Add a friend" })
    await expect(form).toBeVisible()
    await form.getByRole("button", { name: "Cancel" }).click()
    await expect(person.page).toHaveURL("/app/friends")
    await expect(form).toHaveCount(0)
    await person.context.close()
  })

  test("keeps the narrow screen usable at 200% text", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-narrow"),
      "Narrow Person",
      { needsOnboarding: true }
    )
    await person.page.setViewportSize({ height: 844, width: 390 })
    await person.page.goto("/welcome")
    await expect(aboutHeading(person.page)).toBeVisible()

    await person.page.evaluate(() => {
      document.documentElement.style.fontSize = "200%"
    })

    const continueButton = person.page.getByRole("button", {
      name: "Continue",
    })
    await continueButton.scrollIntoViewIfNeeded()
    await expect(continueButton).toBeVisible()
    await expect(person.page.getByLabel("Default currency")).toBeVisible()

    // No sideways scrolling: every line of text wraps inside the 390px column.
    const overflows = await person.page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    )
    expect(overflows).toBeLessThanOrEqual(1)
    await person.context.close()
  })
})

test.describe("first-run onboarding that could not be completed", () => {
  test("lets the person in and finishes the call at the next page load", async ({
    browser,
  }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-unreachable"),
      "Unreachable Person",
      { needsOnboarding: true }
    )
    await setWelcomeSkipped(person.context, person.person.id)

    await person.page.goto("/app")

    await expect(
      person.page.getByRole("button", { name: /^Account:/ })
    ).toBeVisible()
    await expect(person.page).not.toHaveURL(/\/welcome/)

    await expect
      .poll(async () => {
        const me = await apiJsonAs<{ needs_onboarding: boolean }>(
          person.token,
          "/v1/me"
        )
        return me.needs_onboarding
      })
      .toBe(false)
    expect(await hasWelcomeSkipped(person.context)).toBe(false)
    await person.context.close()
  })

  test("sends another person to the flow", async ({ browser }) => {
    const first = await signInAs(
      browser,
      personEmail("welcome-cookie-owner"),
      "Cookie Owner",
      { needsOnboarding: true }
    )
    const second = await signInAs(
      browser,
      personEmail("welcome-cookie-other"),
      "Other Person",
      { needsOnboarding: true }
    )

    await setWelcomeSkipped(second.context, first.person.id)
    await second.page.goto("/app")

    await expect(second.page).toHaveURL(/\/welcome\?return_to=%2Fapp$/)
    await expect(aboutHeading(second.page)).toBeVisible()
    await first.context.close()
    await second.context.close()
  })

  test("signing out forgets the person", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-sign-out"),
      "Signing Out",
      { needsOnboarding: true }
    )
    await setWelcomeSkipped(person.context, person.person.id)

    const response = await person.context.request.post("/auth/logout")

    expect(response.ok()).toBe(true)
    expect(await hasWelcomeSkipped(person.context)).toBe(false)
    await person.context.close()
  })
})

test.describe("first-run onboarding return target", () => {
  const hostileTargets = [
    "//evil.example",
    "/\\evil.example",
    "https://evil.example/app",
    "/join/anything",
    "/device?user_code=BCDF-GHJK",
  ]

  for (const [index, target] of hostileTargets.entries()) {
    test(`refuses ${target} and lands on the app`, async ({ browser }) => {
      const person = await signInAs(
        browser,
        personEmail(`welcome-target-${index}`),
        "Guarded Person",
        { needsOnboarding: true }
      )

      await person.page.goto(`/welcome?return_to=${encodeURIComponent(target)}`)
      await expect(aboutHeading(person.page)).toBeVisible()
      await person.page.getByRole("button", { name: "Skip" }).click()

      await expect(person.page).toHaveURL(`${e2eEnv.webUrl}/app`)
      expect(new URL(person.page.url()).origin).toBe(e2eEnv.webUrl)
      await person.context.close()
    })
  }
})

test.describe("first-run onboarding stays out of the way", () => {
  test("shows an invite link instead of the flow", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-invite"),
      "Invited Person",
      { needsOnboarding: true }
    )

    await person.page.goto(await invitePath("Maple Street"))

    await expect(
      person.page.getByRole("heading", { level: 1, name: "Which one is you?" })
    ).toBeVisible()
    await expect(person.page).not.toHaveURL(/\/welcome/)
    await person.context.close()
  })

  test("shows the device page instead of the flow", async ({ browser }) => {
    const person = await signInAs(
      browser,
      personEmail("welcome-device"),
      "Claiming Person",
      { needsOnboarding: true }
    )

    await person.page.goto("/device")

    await expect(
      person.page.getByRole("heading", { level: 1, name: "Approve a device" })
    ).toBeVisible()
    await expect(person.page).not.toHaveURL(/\/welcome/)
    await person.context.close()
  })

  test("sends a complete person from /welcome back to the app", async ({
    page,
  }) => {
    await page.goto("/welcome")

    await expect(page).toHaveURL(`${e2eEnv.webUrl}/app`)
    await expect(page.getByRole("button", { name: /^Account:/ })).toBeVisible()
  })
})
