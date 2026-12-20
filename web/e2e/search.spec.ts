import { expect, test } from "@playwright/test"

import { expectToast, openApp, seededGroup } from "./support/app"
import { todayIso } from "./support/dates"
import { apiFetch, apiJson, devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("search", () => {
  test("searches expenses by text", async ({ page }) => {
    await openApp(page, "/app/expenses")
    await expect(
      page.getByRole("heading", { level: 1, name: "All expenses" })
    ).toBeVisible()
    await page.getByRole("textbox", { name: "Search expenses" }).fill("Rent")

    await expect(
      page.getByRole("link", { name: /Rent.*You paid \$2,400\.00/ })
    ).toBeVisible()
    await expect(page.getByRole("link", { name: /Hydro bill/ })).toHaveCount(0)

    await page
      .getByRole("textbox", { name: "Search expenses" })
      .fill("no such thing")
    await expect(page.getByText("No matching expenses")).toBeVisible()
    await expect(
      page.getByText("Try another search or clear the filters.")
    ).toBeVisible()
    await page.getByRole("button", { name: "Clear search" }).click()
    await expect(
      page.getByRole("link", { name: /Rent.*You paid \$2,400\.00/ })
    ).toBeVisible()
  })

  test("points a person search at the people filter", async ({ page }) => {
    await openApp(page, "/app/expenses")
    await expect(page.getByPlaceholder("Search expenses")).toBeVisible()
    await expect(page.getByText("Looking for a person?")).toBeVisible()
    await page.getByRole("button", { name: "Filter by people" }).click()
    await expect(
      page.getByRole("combobox", { name: "Person", exact: true })
    ).toBeFocused()
  })

  test("clears filters from the empty state and keeps the search text", async ({
    page,
  }) => {
    await openApp(page, "/app/expenses")
    await page
      .getByRole("textbox", { name: "Search expenses" })
      .fill("no such thing")
    await page.getByRole("button", { name: /Filters/ }).click()
    await page
      .getByRole("combobox", { name: "Group", exact: true })
      .selectOption({ label: "Maple Street" })
    await page.keyboard.press("Escape")
    await expect(page.getByText("No matching expenses")).toBeVisible()
    const emptyState = page
      .getByRole("status")
      .filter({ hasText: "No matching expenses" })
    await emptyState.getByRole("button", { name: "Clear filters" }).click()
    await expect(page.getByText("No matching expenses")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Clear filters" })
    ).toHaveCount(0)
    await page.getByRole("button", { name: "Clear search" }).click()
    await expect(page.getByRole("link", { name: /Rent/ })).toBeVisible()
  })

  test("keeps the applied range while a reversed date draft is corrected", async ({
    page,
  }) => {
    await openApp(page, "/app/expenses?q=Rent&from=2000-01-01&to=2099-12-31")
    const rent = page.getByRole("link", { name: /Rent.*You paid/ })
    await expect(rent).toBeVisible()
    await page.getByRole("button", { name: /^Filters/ }).click()
    const toDate = page.getByLabel("To date")
    await toDate.fill("1999-12-31")
    await expect(toDate).toHaveAccessibleDescription(
      "The To date must be on or after the From date."
    )
    await expect(toDate).toBeFocused()
    await expect(page).toHaveURL(/to=2099-12-31/)
    await expect(rent).toBeVisible()

    await page.keyboard.press("Escape")
    await expect(
      page.getByRole("button", { name: "Remove Jan 1 – Dec 31 filter" })
    ).toBeVisible()
    await page.getByRole("button", { name: "More actions" }).click()
    await expect(
      page.getByRole("menuitem", { name: "Export CSV" })
    ).toBeDisabled()
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "Edit dates" }).click()
    await expect(toDate).toBeFocused()
    await expect(toDate).toHaveValue("1999-12-31")
    await toDate.fill("2098-03-01")
    await expect(page).toHaveURL(/to=2098-03-01/)
    await expect(toDate).not.toHaveAttribute("aria-invalid", "true")
    await page.keyboard.press("Escape")
    await expect(
      page.getByRole("button", { name: "Remove Jan 1 – Mar 1 filter" })
    ).toBeVisible()
    await page.getByRole("button", { name: "More actions" }).click()
    await expect(
      page.getByRole("menuitem", { name: "Export CSV" })
    ).toHaveAttribute("href", "/v1/export/expenses.csv")
  })

  test("names conversions in an empty search", async ({ page }) => {
    await openApp(page, "/app/expenses?kind=conversion&q=no-such-conversion")
    const empty = page
      .getByRole("status")
      .filter({ hasText: "No matching conversions" })
    await expect(empty).toBeVisible()
    await empty.getByRole("button", { name: "Clear filters" }).click()
    await expect(page).toHaveURL(/q=no-such-conversion$/)
    await expect(page.getByText("No matching expenses")).toBeVisible()
  })

  test("@mobile opens the editor from the search toolbar", async ({ page }) => {
    await page.setViewportSize({ height: 812, width: 375 })
    await openApp(page, "/app/expenses?q=Rent")

    const add = page
      .getByRole("main")
      .getByRole("button", { name: "Add expense" })
    await expect(page.getByRole("button", { name: "Add expense" })).toHaveCount(
      1
    )
    await add.click()
    const editor = page.getByRole("dialog", { name: "Add expense" })
    await expect(editor).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(editor).toBeHidden()
    await expect(add).toBeFocused()
  })

  test("filters by group, person, kind and dates", async ({ page }) => {
    await openApp(page, "/app/expenses")
    await page.getByRole("button", { name: /Filters/ }).click()

    await page
      .getByRole("combobox", { name: "Group", exact: true })
      .selectOption({ label: "Maple Street" })
    await expect(page.getByText("Maple Street").first()).toBeVisible()
    await page
      .getByRole("combobox", { name: "Kind", exact: true })
      .selectOption({ label: "Payments" })
    await expect(
      page.getByRole("link", { name: /You paid Alex Chen.*\$120\.00/ })
    ).toBeVisible()
    await expect(page.getByRole("link", { name: /Rent/ })).toHaveCount(0)

    await page
      .getByRole("combobox", { name: "Person", exact: true })
      .selectOption({ label: "Alex Chen" })
    await expect(
      page.getByRole("link", { name: /You paid Alex Chen.*\$120\.00/ })
    ).toBeVisible()

    await page
      .getByRole("dialog")
      .getByRole("button", { name: "Clear filters" })
      .click()
    await expect(page.getByRole("link", { name: /Rent/ })).toBeVisible()
  })

  test("shows deleted expenses and restores one", async ({ page }) => {
    const group = await seededGroup("Maple Street")
    const me = await devApi.me()
    const created = await apiJson<{ id: string }>("/v1/expenses", {
      body: JSON.stringify({
        category: "dining",
        currency: "USD",
        date: todayIso(),
        description: "E2E deleted dinner",
        group_id: group.id,
        payers: [{ paid_minor: 2000, person_id: me.id }],
        split: {
          method: "equal",
          participants: [{ person_id: me.id }],
        },
        total_minor: 2000,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
    await apiFetch(`/v1/expenses/${created.id}`, { method: "DELETE" })

    await openApp(page, "/app/expenses?q=E2E%20deleted%20dinner")
    await expect(
      page.getByRole("link", { name: /E2E deleted dinner/ })
    ).toHaveCount(0)

    await page.getByRole("button", { name: /Filters/ }).click()
    await page.getByRole("checkbox", { name: "Include deleted" }).click()
    await expect(
      page.getByRole("link", { name: /E2E deleted dinner/ }).first()
    ).toBeVisible()
    await expect(
      page.getByText("In the bin", { exact: true }).first()
    ).toBeVisible()

    await page.getByRole("button", { name: "Restore" }).first().click()
    await expectToast(page, "Expense restored")
    await expect(
      page.getByRole("link", { name: /E2E deleted dinner/ }).first()
    ).toBeVisible()
  })
})
