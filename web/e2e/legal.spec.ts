import { expect, type Page, test } from "@playwright/test"

import { openApp } from "./support/app"
import { resetSeed } from "./support/harness"

const legalPages = [
  { heading: "Privacy policy", path: "/privacy" },
  { heading: "Terms of use", path: "/terms" },
  { heading: "Support", path: "/support" },
] as const

const legalNav = (page: Page) =>
  page.getByRole("navigation", { name: "Policy and support" })

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("legal pages", () => {
  test("shows the three policy pages to a signed-out visitor", async ({
    page,
    request,
  }) => {
    for (const legal of legalPages) {
      await page.goto(legal.path)

      await expect(
        page.getByRole("heading", { level: 1, name: legal.heading })
      ).toBeVisible()
      await expect(
        page.getByText(/^Last updated: [A-Z][a-z]+ \d{1,2}, \d{4}$/)
      ).toBeVisible()
      await expect(page.getByRole("button", { name: /^Account:/ })).toHaveCount(
        0
      )

      const response = await request.get(legal.path)
      expect(response.status()).toBe(200)
      expect(await response.text()).toContain(legal.heading)
    }
  })

  test("names PostHog and what it receives in the privacy policy", async ({
    page,
  }) => {
    await page.goto("/privacy")

    await expect(
      page.getByRole("heading", { name: "Analytics and crash reports" })
    ).toBeVisible()
    await expect(page.getByText(/We use PostHog/)).toBeVisible()
    await expect(page.getByText(/hosted in the United States/)).toBeVisible()
    await expect(
      page.getByText(/sends nothing until its operator configures one/)
    ).toBeVisible()
    await expect(page.getByText(/Share masked session replays/)).toBeVisible()
    await expect(page.getByText(/off by default/)).toBeVisible()
    await expect(page.getByText(/are not recorded/)).toBeVisible()
  })

  test("links each policy page from the footer and from Settings", async ({
    page,
  }) => {
    await page.goto("/privacy")

    const links = legalNav(page).getByRole("link")
    await expect(links).toHaveCount(3)

    await links.filter({ hasText: "Terms of use" }).click()
    await expect(page).toHaveURL(/\/terms$/)
    await expect(
      page.getByRole("heading", { level: 1, name: "Terms of use" })
    ).toBeVisible()

    await legalNav(page).getByRole("link", { name: "Support" }).click()
    await expect(page).toHaveURL(/\/support$/)
    await expect(
      page.getByRole("heading", { level: 1, name: "Support" })
    ).toBeVisible()

    await legalNav(page).getByRole("link", { name: "Privacy policy" }).click()
    await expect(page).toHaveURL(/\/privacy$/)

    await openApp(page, "/app/settings")
    const settingsLinks = legalNav(page).getByRole("link")
    await expect(settingsLinks).toHaveCount(3)
    await settingsLinks.filter({ hasText: "Privacy policy" }).click()
    await expect(page).toHaveURL(/\/privacy$/)
    await expect(
      page.getByRole("heading", { level: 1, name: "Privacy policy" })
    ).toBeVisible()
  })
})
