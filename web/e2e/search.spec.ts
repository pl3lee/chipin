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

  test("refuses a reversed date range before searching", async ({ page }) => {
    await openApp(page, "/app/expenses")
    await page.getByRole("button", { name: /Filters/ }).click()
    await page.getByLabel("From date").fill("2026-10-02")
    await expect(page).toHaveURL(/from=2026-10-02/)
    await page.getByLabel("To date").fill("2026-10-01")
    await expect(page.getByLabel("To date")).toHaveValue("2026-10-01")
    await expect(
      page.getByText("The To date must be on or after the From date.")
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("link", { name: /Rent/ })).toHaveCount(0)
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
