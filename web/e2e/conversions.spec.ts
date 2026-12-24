import { expect, test } from "@playwright/test"

import {
  clickToastAction,
  closeDialog,
  expectToast,
  groupPath,
  openApp,
  seededGroup,
} from "./support/app"
import { todayIso } from "./support/dates"
import { apiFetch, apiJson, devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

type ConversionRow = {
  id: string
  description: string
  kind: string
  conversion_id: string | null
  deleted_at: string | null
}

const conversionRows = async () =>
  await apiJson<{ expenses: ConversionRow[] }>(
    "/v1/expenses?kind=conversion&include_deleted=true"
  )

const post = async (path: string, body: unknown) =>
  await apiJson<Record<string, unknown>>(path, {
    body: JSON.stringify(body),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  })

// A group whose balances are not all in its default currency.
const addForeignBalance = async () => {
  const group = await seededGroup("Maple Street")
  const me = await devApi.me()
  const friends = await devApi.friends()
  const alex = friends.find((friend) => friend.name === "Alex Chen")
  if (!alex) {
    throw new Error("the seed has no Alex Chen")
  }
  await post("/v1/expenses", {
    category: "dining",
    currency: "CAD",
    date: todayIso(),
    description: "E2E CAD dinner",
    group_id: group.id,
    payers: [{ paid_minor: 10000, person_id: alex.id }],
    split: {
      method: "equal",
      participants: [{ person_id: me.id }, { person_id: alex.id }],
    },
    total_minor: 10000,
  })
  return group
}

test.describe("conversions", () => {
  test("converts group balances, undoes it and restores it from detail", async ({
    page,
  }) => {
    await addForeignBalance()
    await openApp(page, `${await groupPath("Maple Street")}/balances`)
    await page.getByRole("button", { name: "Convert balances" }).click()
    const dialog = page.getByRole("dialog", { name: "Convert balances" })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "Preview" }).click()
    await expect(dialog.getByText(/CA\$50\.00/).first()).toBeVisible()

    let heldBalances = 0
    let continuedBalances = 0
    let releaseBalances = () => {}
    const balancesGate = new Promise<void>((resolve) => {
      releaseBalances = resolve
    })
    await page.route("**/v1/groups/*/balances", async (route) => {
      heldBalances += 1
      await balancesGate
      await route.continue()
      continuedBalances += 1
    })
    try {
      await dialog.getByRole("button", { name: "Convert to USD" }).click()
      await expect.poll(() => heldBalances).toBeGreaterThan(0)
      await expectToast(page, "Balances in Maple Street converted to USD.")
    } finally {
      releaseBalances()
      await expect.poll(() => continuedBalances).toBeGreaterThan(0)
      await page.unroute("**/v1/groups/*/balances")
    }

    await clickToastAction(page, "View")
    const viewed = page.getByRole("dialog", { name: "Converted to USD" })
    await expect(viewed).toBeVisible()
    await closeDialog(page)
    const rows = await conversionRows()
    const conversion = rows.expenses.find((row) => row.deleted_at === null)
    expect(conversion?.description).toBe("Converted to USD")

    await openApp(page, "/app/expenses?q=Converted&kind=conversion")
    await page
      .getByRole("link", { name: /Converted to USD/ })
      .first()
      .click()
    const detail = page.getByRole("dialog", { name: "Converted to USD" })
    await expect(detail.getByText("Rates of 15 Jan 2026.")).toBeVisible()
    await detail.getByRole("button", { name: "Undo conversion" }).click()
    await page
      .getByRole("alertdialog", { name: "Undo this conversion?" })
      .getByRole("button", { name: "Undo conversion" })
      .click()

    await expect(detail.getByRole("status")).toHaveText("Conversion undone.")
    const undone = await conversionRows()
    expect(
      undone.expenses.find((row) => row.id === conversion?.id)?.deleted_at
    ).toBeTruthy()

    await detail.getByRole("button", { name: "Restore", exact: true }).click()
    await expect(detail.getByRole("status")).toHaveText("Conversion restored.")
    await expect(
      detail.getByRole("button", { name: "Undo conversion" })
    ).toBeEnabled()
    const restored = await conversionRows()
    expect(
      restored.expenses.find((row) => row.id === conversion?.id)?.deleted_at
    ).toBeNull()
  })

  test("restores a deleted conversion from the expense list", async ({
    page,
  }) => {
    await addForeignBalance()
    const group = await seededGroup("Maple Street")
    const created = await post("/v1/conversions", {
      currency: "USD",
      group_id: group.id,
    })
    await apiFetch(`/v1/conversions/${created.id}`, { method: "DELETE" })

    await openApp(page, "/app/expenses?q=Converted&kind=conversion&deleted=1")
    await expect(page.getByText("Converted to USD").first()).toBeVisible()
    await page.getByRole("button", { name: "Restore" }).first().click()
    await expectToast(page, "Conversion restored")

    const rows = await conversionRows()
    expect(rows.expenses[0]?.deleted_at).toBeNull()
  })

  test("converts the direct balance with a friend", async ({ page }) => {
    await openApp(page, "/app/friends")
    await page
      .getByRole("listitem")
      .filter({ hasText: "Alex Chen" })
      .getByRole("link")
      .click()
    await page.getByRole("button", { name: "More actions" }).click()
    await page
      .getByRole("menuitem", { name: "Convert direct balances" })
      .click()

    const dialog = page.getByRole("dialog", { name: "Convert balances" })
    await dialog.getByRole("button", { name: "Preview" }).click()
    await expect(dialog.getByText(/CA\$200\.00/).first()).toBeVisible()
    await dialog.getByRole("button", { name: "Convert to USD" }).click()
    await expectToast(page, "Direct balance with Alex Chen converted to USD.")
    await expect(
      page.getByRole("link", { name: /Converted to USD/ }).first()
    ).toBeVisible()
  })

  test("shows converted amounts and refuses a conversion without rates", async ({
    page,
  }) => {
    await openApp(page, await groupPath("Lisbon trip"))
    await page
      .getByRole("link", { name: /Taberna do Mar dinner/ })
      .first()
      .click()
    const detail = page.getByRole("dialog", { name: "Taberna do Mar dinner" })
    await expect(
      detail.getByText("Rates of 15 Jan 2026", { exact: true })
    ).toBeVisible()

    await addForeignBalance()
    await openApp(page, `${await groupPath("Maple Street")}/balances`)
    await page.getByRole("button", { name: "Convert balances" }).click()
    const dialog = page.getByRole("dialog", { name: "Convert balances" })
    await dialog.getByRole("combobox", { name: "Target currency" }).click()
    await page.getByRole("option", { name: /GBP/ }).click()
    await dialog.getByRole("button", { name: "Preview" }).click()

    await expect(dialog.getByRole("alert")).toContainText(
      "ChipIn has no exchange rate for GBP"
    )
    await expect(
      dialog.getByRole("button", { name: "Convert to GBP" })
    ).toBeDisabled()
    await expect(dialog.getByRole("button", { name: "Retry" })).toBeHidden()
  })

  test("offers Retry when the rates service is unavailable", async ({
    page,
  }) => {
    await addForeignBalance()
    await page.route("**/v1/conversions/preview*", async (route) => {
      await route.fulfill({
        body: JSON.stringify({
          detail: "Exchange rates are unavailable right now. Try again later.",
        }),
        contentType: "application/json",
        status: 503,
      })
    })
    await openApp(page, `${await groupPath("Maple Street")}/balances`)
    await page.getByRole("button", { name: "Convert balances" }).click()
    const dialog = page.getByRole("dialog", { name: "Convert balances to USD" })
    await dialog.getByRole("button", { name: "Preview" }).click()
    await expect(dialog.getByRole("alert")).toContainText(
      "Exchange rates are unavailable"
    )
    await expect(dialog.getByRole("button", { name: "Retry" })).toBeVisible()
    await page.unroute("**/v1/conversions/preview*")
    await dialog.getByRole("button", { name: "Retry" }).click()
    await expect(
      dialog.getByText("You will owe in US dollars only.")
    ).toBeVisible()
    await expect(
      dialog.getByRole("button", { name: "Convert to USD" })
    ).toBeEnabled()
  })

  test("an offline preview cannot queue a conversion", async ({ page }) => {
    await addForeignBalance()
    await openApp(page, `${await groupPath("Maple Street")}/balances`)
    await page.getByRole("button", { name: "Convert balances" }).click()
    const dialog = page.getByRole("dialog", {
      name: "Convert balances to USD",
    })
    await dialog.getByRole("button", { name: "Preview" }).click()
    await expect(
      dialog.getByText("You will owe in US dollars only.")
    ).toBeVisible()

    const liveBefore = (await conversionRows()).expenses.filter(
      (row) => row.deleted_at === null
    ).length
    await page.context().setOffline(true)
    await dialog.getByRole("button", { name: "Convert to USD" }).click()
    await expect(dialog.getByRole("alert")).toBeVisible()
    await page.context().setOffline(false)
    const offlineSince = Date.now()
    await expect
      .poll(
        async () => {
          const live = (await conversionRows()).expenses.filter(
            (row) => row.deleted_at === null
          ).length
          return (
            live === liveBefore &&
            Date.now() - offlineSince >= 1500 &&
            (await dialog.getByRole("alert").isVisible())
          )
        },
        { intervals: [250], timeout: 10000 }
      )
      .toBe(true)
    await expect(dialog).toBeVisible()
    const liveAfter = (await conversionRows()).expenses.filter(
      (row) => row.deleted_at === null
    ).length
    expect(liveAfter).toBe(liveBefore)
  })
})
