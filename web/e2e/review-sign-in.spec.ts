import { expect, test } from "@playwright/test"

import { e2eEnv } from "./support/env"
import { resetSeed } from "./support/harness"

test.beforeEach(async () => {
  await resetSeed()
})

test.describe("App Review sign-in", () => {
  test.use({ baseURL: e2eEnv.signedOutWebUrl })

  test("signs the review account in through email", async ({ page }) => {
    await page.goto("/")
    await page.getByLabel("Email").fill(e2eEnv.reviewEmail)
    await page.getByRole("button", { name: "Email me a code" }).click()
    await page.getByLabel("Code").fill(e2eEnv.reviewCode)
    await expect(page).toHaveURL(/\/app(\/|$)/)
    await expect(
      page.getByRole("button", { name: "Account: App Review" })
    ).toBeVisible()
  })

  test("shows a useful error for a wrong code", async ({ page }) => {
    const wrongCode = String(
      (Number(e2eEnv.reviewCode) + 1) % 1_000_000
    ).padStart(6, "0")
    await page.goto("/")
    await page.getByLabel("Email").fill(e2eEnv.reviewEmail)
    await page.getByRole("button", { name: "Email me a code" }).click()
    await page.getByLabel("Code").fill(wrongCode)
    await expect(page.getByRole("alert")).toHaveText(
      "That code is not right. Check the email and try again."
    )
  })
})
