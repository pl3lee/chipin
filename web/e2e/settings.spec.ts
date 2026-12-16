import { expect, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import { nextMonthStartLabel } from "./support/dates"
import { e2eEnv } from "./support/env"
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

    await expect(page.getByText("Import preview")).toBeVisible()
    await expect(page.getByText("Nothing has been imported yet.")).toBeVisible()
    await expect(page.getByText("First rows")).toBeVisible()
    await expect(page.getByText(/paid by you/)).toBeVisible()
    await expect(page.getByText("People")).toBeVisible()
    await expect(
      page.getByRole("combobox", { name: "Who is Sam Rivera" })
    ).toBeVisible()
    await expect(
      page.getByRole("combobox", { name: "Who is Dev User" })
    ).toBeVisible()
    await page
      .getByRole("button", { name: "Import 1 expense", exact: true })
      .click()

    await expectToast(page, "Imported 1 expense")
    await expect(page.getByRole("button", { name: "Open group" })).toBeVisible()
    const expenses = await devApi.expenses("?q=E2E%20imported%20dinner")
    expect(expenses.some((expense) => expense.currency === "USD")).toBe(true)
  })

  test("reports a bad import row without adding people or expenses", async ({
    page,
  }) => {
    await openSettings(page, "import")
    await page.getByRole("combobox", { name: "Group to import into" }).click()
    await page.getByRole("option", { name: "Sunday suppers" }).click()
    const chooser = page.waitForEvent("filechooser")
    await page.getByText("Choose a CSV file").click()
    await (await chooser).setFiles({
      buffer: Buffer.from(
        "Date,Description,Category,Cost,Currency,Dev User,CSV rollback placeholder\n" +
          "2026-09-01,CSV rollback expense,Dining out,10.00,USD,5.00,-5.00\n" +
          "2026-09-02,Bad row,Dining out,10.00,USD,5.00,-6.00\n"
      ),
      mimeType: "text/csv",
      name: "invalid-expenses.csv",
    })
    await expect(page.getByText("Import preview")).toBeVisible()
    await page
      .getByRole("button", { name: "Import 2 expenses", exact: true })
      .click()
    await expect(page.getByRole("alert")).toContainText(
      /Row 3.*Nothing was imported\./
    )

    const group = (await devApi.groups()).find(
      (entry) => entry.name === "Sunday suppers"
    )
    expect(group?.members.map((member) => member.name)).not.toContain(
      "CSV rollback placeholder"
    )
    expect(await devApi.expenses("?q=CSV%20rollback%20expense")).toHaveLength(0)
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

  test("shows how an agent connects and where to approve a device", async ({
    page,
  }) => {
    await openSettings(page, "agents")

    await expect(page.getByText("MCP endpoint")).toBeVisible()
    await expect(
      page.getByText(
        `claude mcp add --transport http chipin ${e2eEnv.webUrl}/mcp`
      )
    ).toBeVisible()
    await expect(page.locator("pre")).not.toContainText("Authorization")

    const deviceButton = page.getByRole("link", {
      name: "Open device approval",
    })
    // The section's action is a secondary button, not a line of bold text.
    await expect(deviceButton).not.toHaveCSS(
      "border-top-color",
      "rgba(0, 0, 0, 0)"
    )

    await deviceButton.click()
    await expect(page).toHaveURL(/\/device$/)
    await expect(
      page.getByRole("heading", { name: "Approve a device" })
    ).toBeVisible()
  })
})
