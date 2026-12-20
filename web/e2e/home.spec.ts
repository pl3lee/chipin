import { expect, test } from "@playwright/test"

import { isMobileViewport, openApp } from "./support/app"
import { resetSeed, signInAs } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("home", () => {
  test("shows the net position, one row per person and the settle-up suggestion", async ({
    page,
  }) => {
    await openApp(page)

    const headline = page.getByRole("heading", { level: 1 })
    await expect(headline).toContainText("Overall, you owe $741.86")
    await expect(headline).toHaveAccessibleName(
      "Estimated total in USD. You owe $741.86."
    )
    const main = page.getByRole("main")
    await expect(main).toContainText(/You owe\s*\$1,166\.52/)
    await expect(main).toContainText(/you are owed\s*\$424\.66/)
    await expect(main).toContainText(
      /Includes CA\$200\.00, €127\.73, .* converted at rates from January 15, 2026/
    )
    await page.getByRole("button", { name: /Includes CA\$200\.00/ }).click()
    await expect(page.getByText("Rates dated 15 Jan 2026")).toBeVisible()

    const rows = page.getByRole("link", {
      name: /(?:Alex Chen|Sam Rivera|Priya Nair|Jordan Blake)/,
    })
    await expect(rows).toHaveCount(4)

    const alexRow = page.getByRole("link", {
      name: /Alex Chen.*owes you CA\$200\.00 and €127\.73, and you owe \$780\.31 Estimated net · you owe \$460\.65 converted at rates of 15 Jan 2026/,
    })
    await expect(alexRow).toBeVisible()
    await expect(alexRow).toContainText("Maple Street, you owe $780.31")
    await expect(alexRow).toContainText("Lisbon trip, owes you €127.73")
    await expect(alexRow).toContainText("Direct, owes you CA$200.00")
    await expect(alexRow).not.toContainText("via Maple Street")
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Alex Chen" })
        .getByRole("button", { name: "Settle up" })
    ).toBeVisible()
    await expect(
      page
        .getByRole("listitem")
        .filter({ hasText: "Sam Rivera" })
        .getByRole("button", { name: "Settle up" })
    ).toBeVisible()

    const samRow = page.getByRole("link", {
      name: /Sam Rivera.*owes you ฿600\.00, and you owe \$386\.21 Estimated net · you owe \$371\.21 converted at rates of 15 Jan 2026/,
    })
    await expect(samRow).toBeVisible()
    await expect(samRow).toContainText("Sunday suppers, you owe $386.21")
    await expect(samRow).toContainText("Direct, owes you ฿600.00")
    const priyaRow = page.getByRole("link", {
      name: /Priya Nair.*owes you ¥2,400 and NT\$480\.00 Estimated net · you are owed \$30\.00 converted at rates of 15 Jan 2026/,
    })
    await expect(priyaRow).toBeVisible()
    await expect(priyaRow).toContainText("Direct NT$480.00 and ¥2,400")
    const jordanRow = page.getByRole("link", {
      name: /Jordan Blake.*owes you \$60\.00/,
    })
    await expect(jordanRow).toBeVisible()
    for (const name of ["Priya Nair", "Jordan Blake"]) {
      await expect(
        page
          .getByRole("listitem")
          .filter({ hasText: name })
          .getByRole("button", { name: "Settle up" })
      ).toHaveCount(0)
    }
  })

  test("opens the friend page from a person row", async ({ page }) => {
    await openApp(page)

    await page
      .getByRole("link", { name: /Alex Chen/ })
      .first()
      .click()

    await expect(page).toHaveURL(/\/app\/friends\//)
    await expect(page.getByRole("heading", { name: "Alex Chen" })).toBeVisible()
  })

  test("opens settle up for one person from the row suggestion", async ({
    page,
  }) => {
    await openApp(page)

    await page
      .getByRole("listitem")
      .filter({ hasText: "Alex Chen" })
      .getByRole("button", { name: "Settle up" })
      .click()

    const dialog = page.getByRole("dialog", { name: "Settle up" })
    await expect(dialog).toBeVisible()
    await dialog
      .getByRole("button", { name: /You owe Alex Chen \$780\.31 Maple Street/ })
      .click()

    await expect(
      dialog.getByRole("button", { name: "I paid Alex Chen" })
    ).toHaveAttribute("aria-pressed", "true")
    await expect(dialog.getByRole("textbox", { name: "Amount" })).toHaveValue(
      "780.31"
    )
    await expect(
      dialog.getByRole("combobox", { name: "Currency" })
    ).toHaveValue("USD")
  })

  test("shows and hides the settled friends", async ({ page }) => {
    await openApp(page)

    const show = page.getByRole("button", {
      name: /^Show \d+ settled friend/,
    })
    await expect(show).toBeVisible()
    await show.click()

    await expect(
      page.getByRole("button", { name: "Hide settled friends" })
    ).toBeVisible()
    await expect(page.getByRole("link", { name: "Grandma" })).toBeVisible()

    await page.getByRole("button", { name: "Hide settled friends" }).click()
    await expect(show).toBeVisible()
  })

  test("shows the first-run actions for a person with no data", async ({
    browser,
  }) => {
    const second = await signInAs(
      browser,
      "e2e-empty@example.com",
      "Empty User"
    )
    await openApp(second.page)
    await expect(
      second.page.getByText(
        "Add a group or an expense and ChipIn keeps track of who owes whom."
      )
    ).toBeVisible()
    await expect(
      second.page.getByRole("button", { name: "New group" })
    ).toBeVisible()
    await expect(
      second.page.getByRole("link", { name: "Import a Splitwise CSV" })
    ).toBeVisible()
    await second.context.close()
  })

  test("@mobile shows the net position and the bottom navigation on a phone", async ({
    page,
  }) => {
    await openApp(page)

    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Overall, you owe $741.86"
    )
    await expect(
      page.getByRole("listitem").filter({ hasText: "Alex Chen" })
    ).toBeVisible()

    if (isMobileViewport(page)) {
      const tabs = page.getByRole("navigation", { name: "Main" })
      await expect(tabs).toBeVisible()
      await expect(tabs.getByRole("link", { name: "Groups" })).toBeVisible()
      await expect(tabs.getByRole("link", { name: "Activity" })).toBeVisible()
    }
  })
})
