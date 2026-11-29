import { expect, test } from "@playwright/test"

import { openApp, seededGroup } from "./support/app"
import { todayIso } from "./support/dates"
import {
  apiJson,
  apiJsonAs,
  createTestUser,
  resetSeed,
} from "./support/harness"

const activityDescription = "E2E activity dinner"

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
      date: todayIso(),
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

test.beforeAll(async () => {
  await resetSeed()
  // Every test below reads the same unread activity, so create it once after
  // the reset instead of letting the first test set it up for the others.
  await addMemberExpense(activityDescription)
})

test.describe("activity", () => {
  test("shows the unread count and marks the feed read", async ({ page }) => {
    await openApp(page)
    const activityLink = page.getByRole("link", { name: /^Activity/ })
    await expect(activityLink).toContainText("1")

    await activityLink.click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Activity" })
    ).toBeVisible()
    await expect(
      page.getByText(`Mia Chen added ${activityDescription}`)
    ).toBeVisible()
    await expect(activityLink).toHaveText("Activity")
  })

  test("opens an expense from its activity row", async ({ page }) => {
    await openApp(page, "/app/activity")
    await page
      .getByRole("link", {
        name: new RegExp(`Mia Chen added ${activityDescription}`),
      })
      .first()
      .click()
    await expect(
      page.getByRole("dialog", { name: activityDescription })
    ).toBeVisible()
    await expect(page).toHaveURL(/expense=/)
  })

  test("shows the feed grouped by day", async ({ page }) => {
    await openApp(page, "/app/activity")
    await expect(
      page.getByRole("heading", { level: 2, name: "Today" })
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: new RegExp(`Mia Chen added ${activityDescription}`),
      })
    ).toBeVisible()
  })
})
