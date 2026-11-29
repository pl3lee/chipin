import { expect, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import { nextMonthStartLabel } from "./support/dates"
import { devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const openSettings = async (
  page: import("@playwright/test").Page,
  tab?: string
) => {
  await openApp(page, tab ? `/app/settings?tab=${tab}` : "/app/settings")
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" })
  ).toBeVisible()
}

test.describe("settings", () => {
  test("updates the profile name and default currency", async ({ page }) => {
    await openSettings(page)
    await page.getByLabel("Name").fill("Devon User")
    await page.getByRole("combobox", { name: "Default currency" }).click()
    await page.getByRole("option", { name: /EUR/ }).click()
    await page.getByRole("button", { name: "Save changes" }).click()

    await expectToast(page, "Profile updated.")
    await expect(
      page.getByRole("button", { name: "Account: Devon User" })
    ).toBeVisible()
    const me = await devApi.me()
    expect(me.name).toBe("Devon User")
    expect(me.default_currency).toBe("EUR")

    await devApi.patchMe({ default_currency: "USD", name: "Dev User" })
  })

  test("stops a recurring expense", async ({ page }) => {
    await openSettings(page, "recurring")
    await expect(page.getByText("Rent").first()).toBeVisible()
    await expect(
      page.getByText(`monthly · next on ${nextMonthStartLabel(new Date())}`)
    ).toBeVisible()
    await page.getByRole("button", { name: "Stop" }).first().click()

    await expectToast(page, 'Stopped repeating "Rent".')
    await expect(page.getByText("Nothing repeats yet")).toBeVisible()
  })

  test("imports a Splitwise CSV into a group", async ({ page }) => {
    await openSettings(page, "import")
    await page.getByRole("combobox", { name: "Group to import into" }).click()
    await page.getByRole("option", { name: "Sunday suppers" }).click()

    const chooser = page.waitForEvent("filechooser")
    await page.getByText("Choose a CSV file").click()
    await (await chooser).setFiles("e2e/fixtures/splitwise.csv")

    await expect(page.getByText("Preview")).toBeVisible()
    await expect(
      page.getByRole("combobox", { name: "Who is Sam Rivera" })
    ).toBeVisible()
    await expect(
      page.getByRole("combobox", { name: "Who is Dev User" })
    ).toBeVisible()
    await page.getByRole("button", { name: "Import", exact: true }).click()

    await expectToast(page, "Imported 1 entry from Splitwise.")
    const expenses = await devApi.expenses("?q=E2E%20imported%20dinner")
    expect(expenses.some((expense) => expense.currency === "USD")).toBe(true)
  })

  test("exports the expense CSV", async ({ page }) => {
    await openSettings(page, "import")
    const download = page.waitForEvent("download")
    await page.getByRole("link", { name: "Export CSV" }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^chipin-.*\.csv$/)
    const path = await file.path()
    const { readFileSync } = await import("node:fs")
    const header = readFileSync(path, "utf8").split("\n")[0]
    expect(header).toContain("Date,Description,Category,Cost,Currency,")
  })

  test("creates, renames and revokes an API key", async ({ page }) => {
    const keyName = `E2E agent ${Date.now()}`
    const renamed = `${keyName} renamed`
    await openSettings(page, "agents")
    await page.getByPlaceholder("Key name, e.g. Claude Code").fill(keyName)
    await page.getByRole("button", { name: "Create key" }).click()

    await expectToast(page, "API key created.")
    await expect(page.getByText("Save this API key now")).toBeVisible()
    const row = page.getByRole("row").filter({ hasText: keyName }).first()
    await expect(row).toBeVisible()
    await expect(
      page.getByText(/claude mcp add --transport http chipin/)
    ).toBeVisible()

    await row.getByRole("button", { name: "Edit API key name" }).click()
    const editing = page.getByRole("row").filter({
      has: page.getByRole("textbox", { name: "API key name" }),
    })
    await editing.getByRole("textbox", { name: "API key name" }).fill(renamed)
    await editing.getByRole("button", { name: "Save API key name" }).click()
    await expectToast(page, "API key renamed.")
    await expect(
      page.getByRole("row").filter({ hasText: renamed }).first()
    ).toBeVisible()

    await page
      .getByRole("row")
      .filter({ hasText: renamed })
      .first()
      .getByRole("button", { name: "Revoke API key" })
      .click()
    await expectToast(page, "API key revoked.")
    await expect(
      page.getByRole("row").filter({ hasText: renamed })
    ).toHaveCount(0)
  })
})
