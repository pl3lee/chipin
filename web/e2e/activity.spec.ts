import { expect, test } from "@playwright/test"

import { openApp, seededGroup } from "./support/app"
import { todayIso } from "./support/dates"
import {
  apiJson,
  apiJsonAs,
  createTestUser,
  devApi,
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

  test("opens a received payment with the same direction as Activity", async ({
    page,
  }) => {
    const group = await seededGroup("Maple Street")
    const me = await devApi.me()
    const alex = group.members.find((member) => member.name === "Alex Chen")
    if (!alex) {
      throw new Error("Maple Street is missing Alex Chen")
    }

    await apiJson("/v1/payments", {
      body: JSON.stringify({
        amount_minor: 4215,
        currency: group.default_currency,
        date: todayIso(),
        from_person_id: alex.id,
        group_id: group.id,
        to_person_id: me.id,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })

    await openApp(page, "/app/activity")
    await page.getByRole("link", { name: /you received \$42\.15/ }).click()

    const detail = page.getByRole("dialog", { name: "Alex paid you" })
    await expect(detail.getByText(/You received/)).toBeVisible()
    await expect(detail).toContainText("You received")
    await expect(detail.getByText("$42.15").first()).toBeVisible()
    const parties = detail.locator("dl")
    await expect(
      parties.getByText("From", { exact: true }).locator("..")
    ).toContainText("Alex Chen")
    await expect(
      parties.getByText("To", { exact: true }).locator("..")
    ).toContainText("You")
    await expect(detail.getByText("You borrowed", { exact: true })).toHaveCount(
      0
    )
    await expect(detail.getByRole("heading", { name: /^Split/ })).toHaveCount(0)
  })
})
