import { expect, test } from "@playwright/test"

import { expectToast, groupPath, openApp } from "./support/app"
import { resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("mobile", () => {
  test("@mobile switches screens with the bottom tabs", async ({ page }) => {
    await openApp(page)
    const tabs = page.getByRole("navigation", { name: "Main" })
    await expect(tabs).toBeVisible()

    await tabs.getByRole("link", { name: "Groups" }).click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Groups" })
    ).toBeVisible()

    await tabs.getByRole("link", { name: "Friends" }).click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Friends" })
    ).toBeVisible()

    await tabs.getByRole("link", { name: "Activity" }).click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Activity" })
    ).toBeVisible()

    await tabs.getByRole("link", { name: "Home" }).click()
    const headline = page.getByRole("heading", { level: 1 })
    await expect(headline).toHaveAccessibleName(
      "Estimated total in USD. You owe $741.86."
    )
    await expect(headline).toContainText(/Overall, you owe/)
    await expect(headline).toContainText("≈")
    await expect(headline).toContainText("$741.86")
  })

  test("@mobile records a settle-up payment from a group", async ({ page }) => {
    await openApp(page, await groupPath("Maple Street"))
    await page.getByRole("button", { name: "Settle up" }).click()

    const dialog = page.getByRole("dialog", { name: "Settle up" })
    await dialog.getByRole("button", { name: "Other payment" }).click()
    await dialog.getByLabel("Who you paid").selectOption({ label: "Alex Chen" })
    await dialog.getByLabel("Amount").fill("10.00")
    await dialog.getByRole("button", { name: "Record $10.00 payment" }).click()

    await expectToast(
      page,
      "Recorded \u00b7 You owe Alex Chen $770.31 in Maple Street now"
    )
    await expect(
      page.getByText("You owe Alex Chen $770.31", { exact: true })
    ).toBeVisible()
  })
})
