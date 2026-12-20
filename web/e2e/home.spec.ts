import { expect, type Page, test } from "@playwright/test"

import { isMobileViewport, openApp } from "./support/app"
import { resetSeed, signInAs } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const section = (page: Page, name: string) =>
  page.locator("section").filter({
    has: page.getByRole("heading", { level: 2, name }),
  })

test.describe("home", () => {
  test("shows the net position and one row per person without payment shortcuts", async ({
    page,
  }) => {
    await openApp(page)

    const headline = page.getByRole("heading", { level: 1 })
    await expect(headline).toHaveAccessibleName(
      "Estimated total in USD. You owe $741.86."
    )
    await expect(headline).toContainText(/Overall, you owe/)
    await expect(headline).toContainText("≈")
    await expect(headline).toContainText("$741.86")
    const main = page.getByRole("main")
    await expect(main).toContainText(/You owe\s*\$1,166\.52/)
    await expect(main).toContainText(/you are owed\s*\$424\.66/)

    const rateDetailsButton = page.getByRole("button", {
      name: /Estimated in USD.*Rates dated 15 Jan 2026.*Show rate details/,
    })
    await expect(rateDetailsButton).toBeVisible()
    await expect(rateDetailsButton).toHaveAccessibleName(
      "Estimated in USD · Rates dated 15 Jan 2026. Show rate details"
    )
    await expect(rateDetailsButton).toContainText(
      "Estimated in USD · Rates dated 15 Jan 2026"
    )
    await rateDetailsButton.click()
    const rates = page.locator('[data-slot="popover-content"]')
    await expect(rates).toBeVisible()
    await expect(rates).toContainText("Converted to USD")
    await expect(rates).toContainText("Rates dated 15 Jan 2026")
    await expect(rates).toContainText("CA$200.00")
    await expect(rates).toContainText("€127.73")

    const rows = page.getByRole("link", {
      name: /(?:Alex Chen|Sam Rivera|Priya Nair|Jordan Blake)/,
    })
    await expect(rows).toHaveCount(4)

    const mixed = section(page, "Mixed balances")
    const owed = section(page, "They owe you")
    await expect(mixed).toBeVisible()
    await expect(owed).toBeVisible()
    await expect(
      page.getByRole("heading", { level: 2, name: "You owe" })
    ).toHaveCount(0)

    const alexRow = mixed.getByRole("listitem").filter({ hasText: "Alex Chen" })
    const alex = alexRow.getByRole("link", { name: /Alex Chen/ })
    await expect(mixed.getByRole("link", { name: /Alex Chen/ })).toHaveCount(1)
    await expect(page.getByRole("link", { name: /Alex Chen/ })).toHaveCount(1)
    await expect(alex).toHaveAccessibleName(
      /Alex Chen.*You are owed.*CA\$200\.00.*€127\.73.*You owe.*\$780\.31.*Estimated net.*\$460\.65/
    )
    await expect(alex).toContainText("CA$200.00")
    await expect(alex).toContainText("€127.73")
    await expect(alex).toContainText("$780.31")
    await expect(alex).toContainText("$460.65")
    await expect(alex).not.toContainText("Maple Street")

    const samRow = mixed.getByRole("listitem").filter({ hasText: "Sam Rivera" })
    const sam = samRow.getByRole("link", { name: /Sam Rivera/ })
    await expect(sam).toHaveAccessibleName(
      /Sam Rivera.*You are owed.*฿600\.00.*You owe.*\$386\.21.*Estimated net.*\$371\.21/
    )
    await expect(sam).toContainText("฿600.00")
    await expect(sam).toContainText("$386.21")
    await expect(sam).toContainText("$371.21")

    const priyaRow = owed
      .getByRole("listitem")
      .filter({ hasText: "Priya Nair" })
    const priya = priyaRow.getByRole("link", { name: /Priya Nair/ })
    await expect(priya).toHaveAccessibleName(
      /Priya Nair.*You are owed.*\$30\.00.*Original amounts:.*¥2,400.*NT\$480\.00/
    )
    await expect(priya).toContainText("$30.00")
    await expect(priya).toContainText("¥2,400")
    await expect(priya).toContainText("NT$480.00")

    const jordanRow = owed
      .getByRole("listitem")
      .filter({ hasText: "Jordan Blake" })
    const jordan = jordanRow.getByRole("link", { name: /Jordan Blake/ })
    await expect(jordan).toHaveAccessibleName(
      /Jordan Blake.*You are owed.*\$60\.00/
    )
    await expect(jordan).toContainText("$60.00")
    await expect(jordan).not.toContainText("≈")
    await expect(jordan).not.toContainText("Estimated net")

    const owedRows = owed.getByRole("listitem")
    await expect(owedRows).toHaveCount(2)
    await expect(owedRows.nth(0)).toContainText("Jordan Blake")
    await expect(owedRows.nth(1)).toContainText("Priya Nair")
    await expect(page.getByRole("button", { name: "Settle up" })).toHaveCount(0)
  })

  test("opens friend detail from a person row and settles up there", async ({
    page,
  }) => {
    await openApp(page)

    await page
      .getByRole("link", { name: /Alex Chen/ })
      .first()
      .click()

    await expect(page).toHaveURL(/\/app\/friends\//)
    await expect(page.getByRole("heading", { name: "Alex Chen" })).toBeVisible()

    await page.getByRole("button", { name: "Settle up" }).click()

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
    await expect(
      page.getByRole("link", { name: /Grandma, not signed up yet/ })
    ).toBeVisible()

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

    const headline = page.getByRole("heading", { level: 1 })
    await expect(headline).toHaveAccessibleName(
      "Estimated total in USD. You owe $741.86."
    )
    await expect(headline).toContainText(/Overall, you owe/)
    await expect(headline).toContainText("≈")
    await expect(headline).toContainText("$741.86")
    const rateDetails = page.getByRole("button", {
      name: /Estimated in USD.*Rates dated 15 Jan 2026.*Show rate details/,
    })
    await expect(rateDetails).toBeVisible()
    await expect(rateDetails).toHaveAccessibleName(
      "Estimated in USD · Rates dated 15 Jan 2026. Show rate details"
    )
    await expect(rateDetails).toContainText(
      "Estimated in USD · Rates dated 15 Jan 2026"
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
