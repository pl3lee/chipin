import { expect, type Page, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import {
  attachTestIdentity,
  detachSignInMethod,
  devApi,
  resetSeed,
} from "./support/harness"

// The person the harness signs in as already resolves to a Google identity, so
// the section starts with one method and nothing to seed. A real Apple consent
// screen cannot run here, so the identity a finished Apple connect would add is
// attached through the test-only route.
const APPLE = {
  email: "dev@privaterelay.appleid.com",
  provider: "apple",
  subject: "e2e-apple-dev",
}

test.beforeAll(async () => {
  await resetSeed()
  // The seed keeps the identities it made, so a rerun starts by dropping the one
  // this suite attaches.
  await detachSignInMethod("apple")
})

const signInMethods = (page: Page) =>
  page.getByRole("region", { name: "Sign-in methods" })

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

    await expect(
      rowFor(page, "Google").getByRole("button", { name: "Disconnect" })
    ).toBeVisible()

    const apple = rowFor(page, "Apple")
    await expect(apple).toContainText("Not connected")
    await expect(apple.getByRole("button", { name: "Connect" })).toBeVisible()
  })

  test("refuses to disconnect the only sign-in method", async ({ page }) => {
    await openSignInMethods(page)
    await disconnect(page, "Google")

    await expect(signInMethods(page).getByRole("alert")).toHaveText(
      "This is your only way to sign in. Connect another one before disconnecting it."
    )
    await expect(
      rowFor(page, "Google").getByRole("button", { name: "Disconnect" })
    ).toBeVisible()
    const methods = await devApi.signInMethods()
    expect(methods.map((method) => method.provider)).toEqual([
      "google",
      "apple",
    ])
    expect(methods.map((method) => method.connected)).toEqual([true, false])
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
