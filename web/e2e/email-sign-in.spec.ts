import { expect, test } from "@playwright/test"
import { openApp } from "./support/app"
import { e2eEnv } from "./support/env"
import { detachSignInMethod, resetSeed } from "./support/harness"

const run = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
const address = (name: string) => `${name}-${run}@example.com`

const mailCode = async (email: string) => {
  const response = await fetch(
    `${e2eEnv.mailpitUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`
  )
  if (!response.ok) throw new Error(`Mailpit search failed: ${response.status}`)
  const result = (await response.json()) as {
    messages: Array<{ Subject: string }>
  }
  const subject = result.messages[0]?.Subject ?? ""
  return subject.match(/^(\d{6}) is your ChipIn code/)?.[1] ?? ""
}

test.beforeEach(async () => {
  await resetSeed()
})

test.describe("signed out", () => {
  test.use({ baseURL: e2eEnv.signedOutWebUrl })

  test("signs up by email and opens onboarding", async ({ page }) => {
    const email = address("signup")
    await page.goto("/")
    await page.getByLabel("Email").fill(email)
    await page.getByRole("button", { name: "Email me a code" }).click()
    await expect(page.getByText("Check your email")).toBeVisible()
    let code = ""
    await expect
      .poll(async () => (code = await mailCode(email)))
      .toMatch(/^\d{6}$/)
    await page.getByLabel("Code").fill(code)
    await expect(page).toHaveURL(/\/welcome\?return_to=%2Fapp/)
    await expect(page.getByRole("heading", { name: "About you" })).toBeVisible()
  })
})

test("connects email from Settings sign-in methods", async ({ page }) => {
  const email = address("connect")
  await openApp(page, "/app/settings?tab=profile")
  const region = page.getByRole("region", { name: "Sign-in methods" })
  await expect(
    region.getByRole("heading", { name: "Sign-in methods" })
  ).toBeVisible()
  await region
    .getByRole("listitem")
    .filter({ hasText: "Email" })
    .getByRole("button", { name: "Connect Email", exact: true })
    .click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Email").fill(email)
  await dialog.getByRole("button", { name: "Send code" }).click()
  let code = ""
  await expect
    .poll(async () => (code = await mailCode(email)))
    .toMatch(/^\d{6}$/)
  await dialog.getByLabel("Code").fill(code)
  await expect(dialog).toBeHidden()
  const emailRow = region.getByRole("listitem").filter({ hasText: email })
  await expect(emailRow).toBeVisible()
  await expect(
    emailRow.getByRole("button", { name: "Disconnect Email", exact: true })
  ).toBeVisible()
  await detachSignInMethod("email")
})
