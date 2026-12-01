import { expect, type Page, test } from "@playwright/test"

import { e2eEnv } from "./support/env"
import { resetSeed } from "./support/harness"

const reviewPath = "/app-review"

// The page is only reachable on a server that lists the review provider, and
// the attempt window is per server: every test starts with a clean seed and an
// unspent window so that one test never decides what the next one sees.
test.beforeEach(async () => {
  await resetSeed()
})

const signIn = async (page: Page, password: string) => {
  await page.getByLabel("Email").fill(e2eEnv.reviewEmail)
  await page.getByLabel("Password").fill(password)
  await page.getByRole("button", { name: "Sign in" }).click()
}

test.describe("App Review sign-in", () => {
  test("signs the review account in from its own page", async ({ page }) => {
    await page.goto(reviewPath)

    await expect(
      page.getByRole("heading", { name: "App Review sign-in" })
    ).toBeVisible()

    await signIn(page, e2eEnv.reviewPassword)

    await expect(page).toHaveURL(/\/app(\/|$)/)
    await expect(
      page.getByRole("button", { name: "Account: App Review" })
    ).toBeVisible()
  })

  test("answers a wrong password in the page, not on another screen", async ({
    page,
  }) => {
    await page.goto(reviewPath)

    await signIn(page, "not-the-review-password")

    await expect(page.getByRole("alert")).toHaveText("Wrong email or password.")
    await expect(page).toHaveURL(reviewPath)
  })

  test("closes the sign-in after ten failures in the window", async ({
    page,
  }) => {
    await page.goto(reviewPath)

    // The window is per server, so spend it rather than count it: what the
    // page has to explain is the refusal at the end, whenever it arrives.
    for (let attempt = 0; attempt < 10; attempt += 1) {
      await page.request.post("/v1/auth/review/session", {
        data: {
          email: e2eEnv.reviewEmail,
          password: "not-the-review-password",
        },
      })
    }

    await signIn(page, e2eEnv.reviewPassword)

    await expect(page.getByRole("alert")).toHaveText(
      "Too many attempts. Try again in 15 minutes."
    )
    await expect(page).toHaveURL(reviewPath)
  })
})
