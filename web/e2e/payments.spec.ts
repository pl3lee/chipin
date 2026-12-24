import { expect, test } from "@playwright/test"

import { expectToast, openApp, seededGroup } from "./support/app"
import { devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const openFriend = async (
  page: import("@playwright/test").Page,
  name: string
) => {
  await openApp(page, "/app/friends")
  await page
    .getByRole("listitem")
    .filter({ hasText: name })
    .getByRole("link")
    .click()
  await page.getByRole("button", { name: "Settle up" }).first().click()
  return page.getByRole("dialog", { name: "Settle up" })
}

test.describe("payments", () => {
  test("records a manual payment and moves the balance", async ({ page }) => {
    const dialog = await openFriend(page, "Sam Rivera")
    await expect(page).toHaveURL(/\/app\/friends\//)
    await dialog.getByRole("button", { name: "Other payment" }).click()
    await dialog.getByRole("button", { name: "I paid Sam Rivera" }).click()
    const record = dialog.getByRole("button", { name: "Record payment" })
    await expect(record).toBeDisabled()
    await expect(record).toHaveAccessibleDescription(
      "Enter an amount to continue"
    )
    await dialog.getByRole("combobox", { name: "Currency" }).selectOption("USD")
    await dialog.getByLabel("Amount").fill("100.00")
    await expect(
      dialog.getByRole("button", { name: "Record $100.00 payment" })
    ).toBeEnabled()
    await dialog.getByLabel("Note").fill("E2E payment")
    await dialog.getByRole("button", { name: "Record $100.00 payment" }).click()

    await expectToast(page, "Recorded · Sam Rivera owes you $100.00 now")
    await expect(
      page.getByText("You owe Sam $286.21", { exact: true })
    ).toBeVisible()
    await expect(
      page.getByText("Sam owes you ฿600.00", { exact: true })
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: /You paid Sam Rivera.*\$100\.00/ })
    ).toBeVisible()

    const payments = await devApi.expenses("?kind=payment")
    const payment = payments.find(
      (entry) => entry.description === "Payment" && entry.total_minor === 10000
    )
    expect(payment?.group_id).toBeNull()
  })

  test("edits and deletes a recorded payment", async ({ page }) => {
    const group = await seededGroup("Maple Street")
    await openApp(page, "/app/friends")
    await page
      .getByRole("listitem")
      .filter({ hasText: "Alex Chen" })
      .getByRole("link")
      .click()

    await page
      .getByRole("link", { name: /You paid Alex Chen.*\$120\.00/ })
      .click()
    const detail = page.getByRole("dialog", { name: "You paid Alex" })
    await expect(detail).toBeVisible()
    await detail.getByRole("button", { name: "Edit", exact: true }).click()

    const editor = page.getByRole("dialog", { name: "Edit payment" })
    await expect(editor.getByLabel("Amount")).toHaveValue("120.00")
    await editor.getByLabel("Amount").fill("125.00")
    await editor.getByRole("button", { name: "Save payment" }).click()
    await expectToast(page, "Payment updated")

    const payments = await devApi.expenses(`?group_id=${group.id}&kind=payment`)
    expect(payments.some((entry) => entry.total_minor === 12500)).toBe(true)

    await page
      .getByRole("link", { name: /You paid Alex Chen.*\$125\.00/ })
      .click()
    const updatedDetail = page.getByRole("dialog", { name: "You paid Alex" })
    await updatedDetail.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await expectToast(page, "Expense deleted")
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Expense deleted" })
      .getByRole("button", { name: "Undo" })
      .click()
    await expectToast(page, "Expense restored")
    await expect(
      page.getByRole("link", { name: /You paid Alex Chen.*\$125\.00/ })
    ).toBeVisible()
  })
})
