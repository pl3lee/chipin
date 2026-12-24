import { expect, test } from "@playwright/test"

import { openApp } from "./support/app"
import { resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("shell", () => {
  test("signs in through the local bypass and shows the seeded shell", async ({
    page,
  }) => {
    await openApp(page)

    await expect(page.getByRole("link", { name: "ChipIn" })).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Account: Dev User" })
    ).toBeVisible()
    await expect(
      page.getByRole("navigation").getByRole("link", { name: "Home" })
    ).toBeVisible()

    for (const group of ["Maple Street", "Sunday suppers", "Lisbon trip"]) {
      await expect(
        page.getByRole("navigation").getByRole("link", { name: group })
      ).toBeVisible()
    }
  })

  test("keeps the session across a reload", async ({ page }) => {
    await openApp(page)
    await page.reload()

    await expect(
      page.getByRole("button", { name: "Account: Dev User" })
    ).toBeVisible()
    await expect(page).toHaveURL(/\/app$/)
  })

  test("navigates to each main screen from the sidebar", async ({ page }) => {
    await openApp(page)
    const navigation = page.getByRole("navigation").first()

    await navigation.getByRole("link", { name: "Activity" }).click()
    await expect(page).toHaveURL(/\/app\/activity$/)
    await expect(page.getByRole("heading", { name: "Activity" })).toBeVisible()

    await navigation.getByRole("link", { name: "Friends" }).click()
    await expect(page).toHaveURL(/\/app\/friends$/)
    await expect(page.getByRole("heading", { name: "Friends" })).toBeVisible()

    await navigation.getByRole("link", { name: "Search" }).click()
    await expect(page).toHaveURL(/\/app\/expenses$/)
    await expect(
      page.getByRole("heading", { name: "All expenses" })
    ).toBeVisible()

    await navigation.getByRole("link", { name: "Home" }).click()
    await expect(page).toHaveURL(/\/app$/)
    await expect(
      page.getByRole("heading", { name: /^Estimated total in USD\. You owe/ })
    ).toBeVisible()
  })

  test("switches the theme to dark and back to light", async ({ page }) => {
    await openApp(page)

    await page.getByRole("button", { name: "Account: Dev User" }).click()
    await page.getByRole("menuitem", { name: "Theme" }).hover()
    await page.getByRole("menuitemradio", { name: "Dark" }).click()
    await expect(page.locator("html")).toHaveClass(/dark/)

    await page.reload()
    await expect(page.locator("html")).toHaveClass(/dark/)

    await page.getByRole("button", { name: "Account: Dev User" }).click()
    await page.getByRole("menuitem", { name: "Theme" }).hover()
    await page.getByRole("menuitemradio", { name: "Light" }).click()
    await expect(page.locator("html")).not.toHaveClass(/dark/)
  })

  test("opens the account menu at 375", async ({ page }) => {
    await page.setViewportSize({ height: 812, width: 375 })
    await openApp(page)

    const account = page.getByRole("button", { name: "Account: Dev User" })
    const target = await account.boundingBox()
    expect(target?.width).toBeGreaterThanOrEqual(44)
    expect(target?.height).toBeGreaterThanOrEqual(44)
    await account.click()

    await expect(page.getByRole("menuitem", { name: "Settings" })).toBeVisible()
    await expect(
      page.getByRole("menuitemradio", { name: "Light" })
    ).toBeVisible()
  })

  test("lists the keyboard shortcuts and closes them with Escape", async ({
    page,
  }) => {
    await openApp(page)
    await page.locator("body").click({ position: { x: 700, y: 600 } })
    await page.keyboard.press("?")

    const dialog = page.getByRole("dialog", { name: "Keyboard shortcuts" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByText("Add an expense")).toBeVisible()
    await expect(dialog.getByText("Go to activity")).toBeVisible()
    await expect(dialog.getByText("Focus search")).toBeVisible()

    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
  })

  test("focuses the expense search with /", async ({ page }) => {
    await openApp(page, "/app/expenses")

    await page.keyboard.press("/")

    await expect(
      page.getByRole("textbox", { name: "Search expenses" })
    ).toBeFocused()
  })

  test("opens the expense editor with N", async ({ page }) => {
    await openApp(page)

    await page.keyboard.press("n")

    await expect(
      page.getByRole("dialog", { name: "Add expense" })
    ).toBeVisible()
  })

  test("opens settle up with S", async ({ page }) => {
    await openApp(page)

    await page.keyboard.press("s")

    await expect(page.getByRole("dialog", { name: "Settle up" })).toBeVisible()
  })
})
