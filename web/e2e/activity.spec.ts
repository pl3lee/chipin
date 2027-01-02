import { expect, test } from "@playwright/test"

import { openApp, seededGroup } from "./support/app"
import { todayIso } from "./support/dates"
import {
  type ApiGroup,
  apiJson,
  apiJsonAs,
  createItemizedExpense,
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
  test("keeps new rows unread until the feed is left", async ({ page }) => {
    await openApp(page)
    const activityLink = page.getByRole("link", { name: /^Activity/ })
    await expect(activityLink).toContainText("1")

    await activityLink.click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Activity" })
    ).toBeVisible()
    await expect(
      page.getByRole("heading", { level: 2, name: "New since your last visit" })
    ).toBeVisible()
    await expect(
      page.getByText(`Mia Chen added ${activityDescription}`)
    ).toBeVisible()
    await expect(activityLink).toContainText("1")

    await page.getByRole("link", { name: /^Home/ }).first().click()
    await expect(page).toHaveURL(/\/app\/?$/)
    await expect(activityLink).toHaveText("Activity")

    await activityLink.click()
    await expect(
      page.getByRole("heading", { level: 2, name: "New since your last visit" })
    ).toHaveCount(0)
    await expect(
      page.getByRole("heading", { level: 2, name: "Today" })
    ).toBeVisible()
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

  test("wraps long unbroken names at 320 pixels", async ({ page }) => {
    const description = `Order_${"8f2c91ab77d04e5f".repeat(4)}`
    const me = await devApi.me()
    const group = await apiJson<ApiGroup>("/v1/groups", {
      body: JSON.stringify({
        default_currency: "USD",
        kind: "home",
        name: "G".repeat(80),
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
    await createItemizedExpense({
      currency: group.default_currency,
      date: todayIso(),
      description,
      groupId: group.id,
      items: [{ amountMinor: 1200, name: "Parcel", personIds: [me.id] }],
      payerId: me.id,
    })

    await page.setViewportSize({ height: 800, width: 320 })
    await openApp(page, "/app/activity")
    await expect(page.getByText(description)).toBeVisible()
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth)
    ).toBe(320)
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

    const detailRequests: string[] = []
    page.on("request", (request) => {
      const path = new URL(request.url()).pathname
      if (request.method() === "GET" && /\/v1\/expenses\/[^/]+$/.test(path)) {
        detailRequests.push(path)
      }
    })

    await openApp(page, "/app/activity")
    const row = page.getByRole("link", {
      name: /^You received.*Payment.*Recorded by you.*\$42\.15/i,
    })
    await expect(row).toBeVisible()
    expect(detailRequests).toHaveLength(0)
    await row.click()

    const detail = page.getByRole("dialog", { name: "Alex paid you" })
    await expect(detail.getByText(/You received\s*\$42\.15/)).toBeVisible()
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

  test("From others hides my own actions", async ({ page }) => {
    const group = await seededGroup("Maple Street")
    const me = await devApi.me()
    await apiJson("/v1/expenses", {
      body: JSON.stringify({
        category: "dining",
        currency: "USD",
        date: todayIso(),
        description: "E2E own activity dinner",
        group_id: group.id,
        payers: [{ paid_minor: 1500, person_id: me.id }],
        split: {
          method: "equal",
          participants: [{ person_id: me.id }],
        },
        total_minor: 1500,
      }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })

    await openApp(page, "/app/activity")
    await expect(
      page.getByText("You added E2E own activity dinner")
    ).toBeVisible()

    await page.getByRole("button", { name: "From others" }).click()
    await expect(
      page.getByText("You added E2E own activity dinner")
    ).toHaveCount(0)
    await expect(
      page.getByText(`Mia Chen added ${activityDescription}`)
    ).toBeVisible()

    await page.getByRole("button", { exact: true, name: "All" }).click()
    await expect(
      page.getByText("You added E2E own activity dinner")
    ).toBeVisible()
  })
  test("opening a group row does not mark the other new rows read", async ({
    page,
  }) => {
    const group = await seededGroup("Maple Street")
    const nia = await createTestUser("nia-activity@example.com", "Nia Okafor")
    await apiJson(`/v1/groups/${group.id}/members`, {
      body: JSON.stringify({ person_id: nia.user_id }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
    const omar = await createTestUser(
      "omar-activity@example.com",
      "Omar Haddad"
    )
    await apiJsonAs(nia.session_token, `/v1/groups/${group.id}/members`, {
      body: JSON.stringify({ person_id: omar.user_id }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })
    await apiJsonAs(nia.session_token, "/v1/expenses", {
      body: JSON.stringify({
        category: "dining",
        currency: "USD",
        date: todayIso(),
        description: "E2E second new dinner",
        group_id: group.id,
        payers: [{ paid_minor: 1800, person_id: nia.user_id }],
        split: {
          method: "equal",
          participants: [{ person_id: nia.user_id }],
        },
        total_minor: 1800,
      }),
      method: "POST",
    })

    await openApp(page, "/app/activity")
    await expect(
      page.getByRole("heading", { level: 2, name: "New since your last visit" })
    ).toBeVisible()
    await page
      .getByRole("link", { name: /Nia Okafor added Omar Haddad/ })
      .click()
    await expect(page).toHaveURL(new RegExp(`/app/groups/${group.id}`))

    await page.getByRole("link", { name: /^Activity/ }).click()
    await expect(
      page.getByRole("heading", { level: 2, name: "New since your last visit" })
    ).toBeVisible()
    await expect(
      page.getByText("Nia Okafor added E2E second new dinner")
    ).toBeVisible()

    await page
      .getByRole("link", { name: /Nia Okafor added Omar Haddad/ })
      .click()
    await expect(page).toHaveURL(new RegExp(`/app/groups/${group.id}`))
    await page.getByRole("link", { name: /^Activity/ }).click()
    await expect(
      page.getByRole("heading", { level: 2, name: "New since your last visit" })
    ).toBeVisible()
    await expect(
      page.getByText("Nia Okafor added E2E second new dinner")
    ).toBeVisible()
  })
})
