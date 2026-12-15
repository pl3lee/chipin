import { expect, type Page, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import {
  attachTestIdentity,
  beginTestConnectGrant,
  createTestUser,
  detachSignInMethod,
  devApi,
  resetSeed,
} from "./support/harness"

const APPLE = {
  email: "dev@privaterelay.appleid.com",
  provider: "apple",
  subject: "e2e-apple-dev",
}

const signInMethodsPath = (query = "") => `/app/settings?tab=profile${query}`

test.beforeAll(async () => {
  await resetSeed()
  await detachSignInMethod("apple")
})

const signInMethods = (page: Page) =>
  page.locator("section").filter({
    has: page.getByRole("heading", { name: "Sign-in methods" }),
  })

const rowFor = (page: Page, provider: string) =>
  signInMethods(page)
    .getByRole("listitem")
    .filter({ hasText: provider })
    .first()

const openSignInMethods = async (page: Page) => {
  await openApp(page, "/app/settings?tab=profile")
  await expect(
    signInMethods(page).getByRole("heading", { name: "Sign-in methods" })
  ).toBeVisible()
  await expect(rowFor(page, "Google")).toContainText("dev@chipin.local")
}

const disconnect = async (page: Page, provider: string) => {
  await rowFor(page, provider)
    .getByRole("button", { name: "Disconnect" })
    .click()
  await page
    .getByRole("dialog")
    .getByRole("button", { name: `Disconnect ${provider}` })
    .click()
}

test.describe("sign-in methods", () => {
  test("lists every sign-in method the server offers", async ({ page }) => {
    await openSignInMethods(page)

    const google = rowFor(page, "Google")
    await expect(google).toContainText("Connected · your only sign-in method")
    await expect(google).toContainText(
      "Connect another method before you can disconnect Google."
    )
    await expect(
      google.getByRole("button", { name: "Disconnect" })
    ).toHaveCount(0)

    const apple = rowFor(page, "Apple")
    await expect(apple).toContainText("Not connected")
    await expect(apple.getByRole("button", { name: "Connect" })).toBeVisible()
  })

  test("offers no disconnect for the only sign-in method", async ({ page }) => {
    await openSignInMethods(page)

    const google = rowFor(page, "Google")
    await expect(google).toContainText("Connected · your only sign-in method")
    await expect(google).toContainText(
      "Connect another method before you can disconnect Google."
    )
    await expect(
      google.getByRole("button", { name: "Disconnect" })
    ).toHaveCount(0)
    const methods = await devApi.signInMethods()
    expect(methods.map((method) => method.provider)).toEqual([
      "google",
      "apple",
    ])
    expect(methods.map((method) => method.connected)).toEqual([true, false])
  })

  test("finishes the connect for the person who started it", async ({
    page,
  }) => {
    const me = await devApi.me()
    const code = await beginTestConnectGrant({ ...APPLE, user_id: me.id })

    await page.goto(signInMethodsPath(`&connect_code=${code}`))

    await expectToast(page, "Connected. You can sign in with it now.")
    await expect(rowFor(page, "Apple")).toContainText("Hidden by Apple")
    await expect(page).not.toHaveURL(/connect_code/)

    await detachSignInMethod("apple")
  })

  test("refuses a connect another person started", async ({ page }) => {
    const other = await createTestUser("other@example.test", "Other Person")
    const code = await beginTestConnectGrant({
      email: "other-apple@example.test",
      provider: "apple",
      subject: "e2e-apple-other",
      user_id: other.user_id,
    })

    await page.goto(signInMethodsPath(`&connect_code=${code}`))

    await expectToast(
      page,
      "That connect belongs to another account, so nothing changed."
    )
    await expect(rowFor(page, "Apple")).toContainText("Not connected")
    await expect(page).not.toHaveURL(/connect_code/)
  })

  test("explains a connect code that is already spent", async ({ page }) => {
    await page.goto(signInMethodsPath("&connect_code=spent-code"))

    await expectToast(
      page,
      "That took too long, so nothing changed. Try again."
    )
    await expect(rowFor(page, "Apple")).toContainText("Not connected")
    await expect(page).not.toHaveURL(/connect_code/)
  })

  test("disconnects a sign-in method once another one remains", async ({
    page,
  }) => {
    const me = await devApi.me()
    await attachTestIdentity({ ...APPLE, user_id: me.id })
    await openSignInMethods(page)

    await expect(rowFor(page, "Apple")).toContainText("Hidden by Apple")
    await disconnect(page, "Apple")

    await expectToast(page, "Apple disconnected.")
    await expect(rowFor(page, "Apple")).toContainText("Not connected")
    await expect(
      rowFor(page, "Apple").getByRole("button", { name: "Connect" })
    ).toBeVisible()
  })
})
