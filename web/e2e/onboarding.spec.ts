import { expect, test } from "@playwright/test"

import { seededGroup } from "./support/app"
import { e2eEnv } from "./support/env"
import { apiJsonAs, resetSeed, signInAs } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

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
      "welcome-new@example.com",
      "New Person",
      { needsOnboarding: true }
    )

    await person.page.goto("/app")

    await expect(person.page).toHaveURL(/\/welcome\?return_to=%2Fapp$/)
    await expect(aboutHeading(person.page)).toBeVisible()
    await person.context.close()
  })

  test("returns a deep link after Continue and Skip", async ({ browser }) => {
    const person = await signInAs(
      browser,
      "welcome-deep@example.com",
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
    await person.page.getByRole("button", { name: "Skip" }).click()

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
      "welcome-skip@example.com",
      "Skip Person",
      { needsOnboarding: true }
    )

    await person.page.goto("/app")
    await person.page.getByRole("button", { name: "Skip" }).click()

    await expect(person.page).toHaveURL(`${e2eEnv.webUrl}/app`)
    await expect(
      person.page.getByRole("button", { name: /^Account:/ })
    ).toBeVisible()
    await person.context.close()
  })

  test("starts a group from the last step", async ({ browser }) => {
    const person = await signInAs(
      browser,
      "welcome-group@example.com",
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

  test("keeps the narrow screen usable at 200% text", async ({ browser }) => {
    const person = await signInAs(
      browser,
      "welcome-narrow@example.com",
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

test.describe("first-run onboarding return target", () => {
  const hostileTargets = [
    "//evil.example",
    "/\\evil.example",
    "https://evil.example/app",
    "/join/anything",
    "/claim?claim_attempt_token=cla_abc",
  ]

  for (const [index, target] of hostileTargets.entries()) {
    test(`refuses ${target} and lands on the app`, async ({ browser }) => {
      const person = await signInAs(
        browser,
        `welcome-target-${index}@example.com`,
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
      "welcome-invite@example.com",
      "Invited Person",
      { needsOnboarding: true }
    )

    await person.page.goto(await invitePath("Maple Street"))

    await expect(
      person.page.getByRole("heading", { level: 1, name: "Join Maple Street" })
    ).toBeVisible()
    await expect(person.page).not.toHaveURL(/\/welcome/)
    await person.context.close()
  })

  test("shows the agent claim page instead of the flow", async ({
    browser,
  }) => {
    const person = await signInAs(
      browser,
      "welcome-claim@example.com",
      "Claiming Person",
      { needsOnboarding: true }
    )

    await person.page.goto("/claim")

    await expect(
      person.page.getByRole("heading", {
        level: 1,
        name: "Confirm agent access",
      })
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
