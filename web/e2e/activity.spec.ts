import { expect, test } from "@playwright/test"

import { openApp, seededGroup } from "./support/app"
import {
  apiJson,
  apiJsonAs,
  createTestUser,
  resetSeed,
} from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const addMemberExpense = async (description: string) => {
  const group = await seededGroup("Maple Street")
  const mia = await createTestUser("mia-activity@example.com", "Mia Chen")
  await apiJson(`/v1/groups/${group.id}/members`, {
    body: JSON.stringify({ person_id: mia.user_id }),
    headers: { "Content-Type": "application/json" },
    method: "POST",
  })
  await apiJsonAs(mia.session_token, "/v1/expenses", {
    body: JSON.stringify({
      category: "dining",
      currency: "USD",
      date: "2026-11-28",
      description,
      group_id: group.id,
      payers: [{ paid_minor: 2000, person_id: mia.user_id }],
      split: {
        method: "equal",
        participants: [{ person_id: mia.user_id }],
      },
      total_minor: 2000,
    }),
    method: "POST",
  })
  return group
}

test.describe("activity", () => {
  test("shows the unread count and marks the feed read", async ({ page }) => {
    await addMemberExpense("E2E activity dinner")

    await openApp(page)
    const activityLink = page.getByRole("link", { name: /^Activity/ })
    await expect(activityLink).toContainText("1")

    await activityLink.click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Activity" })
    ).toBeVisible()
    await expect(
      page.getByText("Mia Chen added E2E activity dinner")
    ).toBeVisible()
    await expect(activityLink).toHaveText("Activity")
  })

  test("opens an expense from its activity row", async ({ page }) => {
    await openApp(page, "/app/activity")
    await page
      .getByRole("link", { name: /Mia Chen added E2E activity dinner/ })
      .first()
      .click()
    await expect(
      page.getByRole("dialog", { name: "E2E activity dinner" })
    ).toBeVisible()
    await expect(page).toHaveURL(/expense=/)
  })

  test("shows the feed grouped by day", async ({ page }) => {
    await openApp(page, "/app/activity")
    await expect(
      page.getByRole("heading", { level: 2, name: "Today" })
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: /Mia Chen added E2E activity dinner/ })
    ).toBeVisible()
  })
})
