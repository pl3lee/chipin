import { expect, test } from "@playwright/test"

import {
  clickToastAction,
  expectToast,
  groupPath,
  isMobileViewport,
  openApp,
} from "./support/app"
import { devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

test.describe("groups", () => {
  test("lists every group with its kind, member count and balance", async ({
    page,
  }) => {
    await openApp(page, "/app/groups")

    await expect(
      page.getByRole("heading", { level: 1, name: "Groups" })
    ).toBeVisible()
    await expect(
      page.getByText("Estimated in USD · Rates dated 15 Jan 2026")
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: /Household.*Maple Street.*2 people.*You owe.*\$780\.31/,
      })
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: /Other.*Sunday suppers.*5 people.*You owe.*\$386\.21/,
      })
    ).toBeVisible()
    const lisbon = page.getByRole("link", {
      name: /Trip.*Lisbon trip.*5 people/,
    })
    await expect(lisbon).toBeVisible()
    await expect(lisbon).toHaveAccessibleName(
      /Trip.*Lisbon trip.*5 people.*You are owed.*approximately.*\$159\.66.*Original amounts:.*€127\.73/
    )
    await expect(lisbon).toContainText("You are owed")
    await expect(lisbon).toContainText("$159.66")
    await expect(lisbon).toContainText("Original amounts:")
    await expect(lisbon).toContainText("€127.73")
  })

  test("creates a group with a name, kind, currency and a new person", async ({
    page,
  }) => {
    await openApp(page, "/app/groups")
    await page.getByRole("button", { name: "New group" }).click()

    const dialog = page.getByRole("dialog", { name: "New group" })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel("Name").fill("Kyoto spring")
    await dialog.getByRole("button", { name: "Trip" }).click()

    const people = dialog.getByPlaceholder("Search or add people")
    await people.fill("Zoe Quinn")
    await people.press("Enter")
    await expect(dialog.getByText("Zoe Quinn").first()).toBeVisible()

    await dialog.getByRole("combobox", { name: "Default currency" }).click()
    await page.getByRole("option", { name: /JPY/ }).click()

    await dialog.getByRole("button", { name: "Create group" }).click()

    await expectToast(page, "Kyoto spring created.")
    await expect(
      page.getByRole("heading", { name: "Kyoto spring" })
    ).toBeVisible()
    await expect(page).toHaveURL(/\/app\/groups\/[0-9a-f-]+\?invite=1$/)
    await expect(page.getByText("2 people")).toBeVisible()
    await expect(
      page.getByRole("heading", { name: "Invite people" })
    ).toBeVisible()
    await expect(
      page.getByText("Share a link so Zoe Quinn can join.")
    ).toBeVisible()
    await expect(page.getByText("No expenses yet")).toBeVisible()

    const groups = await devApi.groups()
    const created = groups.find((group) => group.name === "Kyoto spring")
    expect(created?.kind).toBe("trip")
    expect(created?.default_currency).toBe("JPY")
  })

  test("opens a group with my position and its expense list", async ({
    page,
  }) => {
    await openApp(page, await groupPath("Maple Street"))

    await expect(
      page.getByRole("heading", { name: "Maple Street" })
    ).toBeVisible()
    await expect(page.getByText("2 people")).toBeVisible()
    await expect(page.getByText("You owe Alex Chen $780.31")).toBeVisible()
    await expect(
      page.getByRole("textbox", { name: "Search this group's expenses" })
    ).toBeVisible()
    await expect(
      page.getByRole("link", { name: /Rent.*You paid \$2,400\.00/ })
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: /Movie night snacks Alex Chen paid \$21\.40.*You borrowed \$10\.70/,
      })
    ).toBeVisible()
  })

  test("shows simplified debts for a simplifying group and every pair otherwise", async ({
    page,
  }) => {
    await openApp(page, await groupPath("Sunday suppers"))
    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Balances & totals" }).click()

    await expect(
      page.getByText(
        "Netted across the group, so the fewest payments settle everyone."
      )
    ).toBeVisible()
    const debtRows = page.getByRole("listitem").filter({ hasText: /owes?/ })
    await expect(
      debtRows.filter({ hasText: "Grandma" }).filter({ hasText: "Sam Rivera" })
    ).toContainText("594.18")
    await expect(
      debtRows
        .filter({ hasText: "Jordan Blake" })
        .filter({ hasText: "Priya Nair" })
    ).toContainText("471.43")
    await expect(
      debtRows.filter({ hasText: "You owe" }).filter({ hasText: "Sam Rivera" })
    ).toContainText("386.21")

    await openApp(page, await groupPath("Maple Street"))
    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Balances & totals" }).click()
    await expect(
      page.getByText(
        "Netted across the group, so the fewest payments settle everyone."
      )
    ).toHaveCount(0)
    await expect(
      page.getByRole("listitem").filter({ hasText: "You owe" })
    ).toContainText("780.31")
    await expect(
      page.getByRole("button", { name: /^Settle up with / }).first()
    ).toBeVisible()
  })

  test("shows the spending totals and charts for every range", async ({
    page,
  }) => {
    await openApp(page, `${await groupPath("Maple Street")}/balances`)

    await expect(
      page.getByRole("heading", { name: "Totals", exact: true })
    ).toBeVisible()
    await page.getByRole("button", { name: "All time" }).click()
    await expect(page.getByText(/Spent \$/)).toBeVisible()
    await expect(page.getByText(/Your share \$/)).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Last 3 months" })
    ).toBeVisible()
    await expect(
      page.getByRole("heading", { name: "Your share by category" })
    ).toBeVisible()
    await expect(page.getByText("Rent")).toBeVisible()
    await expect(
      page.getByRole("heading", { name: "Your share by month" })
    ).toBeVisible()
    await expect(page.getByText("I paid")).toBeVisible()
  })

  test("retries unavailable balances and totals independently", async ({
    page,
  }) => {
    const path = await groupPath("Maple Street")
    const groupId = path.split("/").at(-1)
    const balances = `**/v1/groups/${groupId}/balances`
    const totals = `**/v1/groups/${groupId}/totals*`
    await page.route(balances, (route) => route.fulfill({ status: 503 }))
    await page.route(totals, (route) => route.fulfill({ status: 503 }))

    await openApp(page, `${path}/balances`)
    const retryButtons = page.getByRole("button", { name: "Retry" })
    const retryBalances = retryButtons.first()
    const retryTotals = retryButtons.last()
    await expect(retryBalances).toBeEnabled()
    await expect(retryTotals).toBeEnabled()
    await expect(page.getByText("Nobody owes anybody.")).toHaveCount(0)
    await expect(page.getByText("Your balances are unchanged.")).toBeVisible()
    await expect(page.getByText("No spending in this range")).toHaveCount(0)

    await page.unroute(balances)
    await retryBalances.click()
    await expect(
      page.getByRole("button", { name: "Settle up with Alex Chen" })
    ).toBeVisible()
    await expect(retryTotals).toBeEnabled()

    await page.unroute(totals)
    await retryTotals.click()
    await expect(retryButtons).toHaveCount(0)
    await expect(
      page.getByText(/No spending in this range|Spent \$/)
    ).toBeVisible()
    await page.getByRole("button", { name: "All time", exact: true }).click()
    await expect(page.getByText(/Spent \$/)).toBeVisible()
    await expect(retryButtons).toHaveCount(0)
  })

  test("settings shows member balances, blocked removal, and a simplify preview", async ({
    page,
  }) => {
    await openApp(page, `${await groupPath("Sunday suppers")}/settings`)

    await expect(page.getByText(/Sam Rivera is owed/)).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Remove Sam Rivera" })
    ).toBeDisabled()
    await expect(
      page.getByRole("button", { name: "Leave group" })
    ).toBeDisabled()
    await expect(page.getByText("10 suggested payments change.")).toBeVisible()

    await page.getByRole("button", { name: "Preview" }).click()
    await expect(
      page.getByText("Suggested payments after this change")
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Keep every pair" })
    ).toBeVisible()
  })

  test("archives a group and unarchives it again", async ({ page }) => {
    await openApp(page, await groupPath("Lisbon trip"))

    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Archive group" }).click()
    await expectToast(page, "Archived Lisbon trip.")
    await expect(page.getByText("Archived", { exact: true })).toBeVisible()

    await clickToastAction(page, "Undo")
    await expectToast(page, "Unarchived Lisbon trip.")
    await expect(page.getByText("Archived", { exact: true })).toBeHidden()

    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Archive group" }).click()
    await expectToast(page, "Archived Lisbon trip.")

    await openApp(page, "/app/groups")
    await expect(page.getByRole("link", { name: /Lisbon trip/ })).toBeHidden()

    await openApp(page, await groupPath("Lisbon trip"))
    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Unarchive group" }).click()
    await expectToast(page, "Unarchived Lisbon trip.")
    await expect(page.getByText("Archived", { exact: true })).toBeHidden()
  })

  test("deletes an empty group", async ({ page }) => {
    await openApp(page, "/app/groups")
    await page.getByRole("button", { name: "New group" }).click()
    const create = page.getByRole("dialog", { name: "New group" })
    await create.getByLabel("Name").fill("Temporary group")
    await create.getByRole("button", { name: "Create group" }).click()
    await expectToast(page, "Temporary group created.")
    await expect(page).toHaveURL(/\/app\/groups\/[0-9a-f-]+\?invite=1$/)

    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Settings" }).click()
    await expect(page.getByText("Settled up in this group.")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Delete group" })
    ).toBeDisabled()
    await expect(
      page.getByText("Archive this group before you delete it.")
    ).toBeVisible()
    await page.getByRole("button", { name: "Archive", exact: true }).click()
    await expectToast(page, "Archived Temporary group.")
    await page.getByRole("button", { name: "Delete group" }).click()
    const confirm = page.getByRole("alertdialog")
    await expect(
      confirm.getByRole("heading", {
        name: "Delete Temporary group permanently?",
      })
    ).toBeVisible()
    await confirm.getByRole("button", { name: "Delete group" }).click()

    await expectToast(page, "Temporary group deleted.")
    await expect(page).toHaveURL(/\/app\/groups$/)
    await expect(
      page.getByRole("link", { name: /Temporary group/ })
    ).toBeHidden()
    const groups = await devApi.groups()
    expect(groups.some((group) => group.name === "Temporary group")).toBe(false)
  })

  test("shows the section error instead of the empty state when expenses fail to load", async ({
    page,
  }) => {
    await page.route("**/v1/expenses*", async (route) => {
      await route.fulfill({
        body: JSON.stringify({ detail: "boom" }),
        contentType: "application/json",
        status: 500,
      })
    })
    await openApp(page, await groupPath("Maple Street"))
    await expect(page.getByText("Couldn't load expenses.")).toBeVisible()
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible()
    await expect(page.getByText("No expenses yet")).toBeHidden()
  })

  test("keeps the rows and offers Retry when the next page fails to load", async ({
    page,
  }) => {
    let nextPageRequests = 0
    await page.route("**/v1/expenses*", async (route) => {
      if (route.request().url().includes("cursor=")) {
        nextPageRequests += 1
        await route.fulfill({
          body: JSON.stringify({ detail: "boom" }),
          contentType: "application/json",
          status: 500,
        })
        return
      }
      const response = await route.fetch()
      const body = (await response.json()) as { next_cursor?: string }
      body.next_cursor = "next-page"
      await route.fulfill({
        body: JSON.stringify(body),
        contentType: "application/json",
        status: response.status(),
      })
    })
    await openApp(page, await groupPath("Lisbon trip"))
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.getByText("Couldn't load more.")).toBeVisible({
      timeout: 20_000,
    })
    await expect(page.getByRole("button", { name: "Retry" })).toBeVisible()
    await expect(page.getByText(/Late checkout/)).toBeVisible()
    const settled = nextPageRequests
    await page.waitForTimeout(2_000)
    expect(nextPageRequests).toBe(settled)
  })

  test("shows a group that is not available without a retry", async ({
    page,
  }) => {
    await openApp(page, "/app/groups/11111111-1111-1111-1111-111111111111")
    await expect(page.getByText("This group is not available")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Back to groups" })
    ).toBeVisible()
    await expect(page.getByRole("button", { name: "Retry" })).toBeHidden()
  })

  test("asks before discarding a changed new-group form", async ({ page }) => {
    await openApp(page, "/app/groups")
    await page.getByRole("button", { name: "New group" }).click()
    const dialog = page.getByRole("dialog", { name: "New group" })
    await dialog.getByLabel("Name").fill("Discard me")
    await dialog.getByRole("button", { name: "Cancel" }).click()

    const discard = page.getByRole("alertdialog")
    await expect(
      discard.getByRole("heading", { name: "Discard this group?" })
    ).toBeVisible()
    await discard.getByRole("button", { name: "Keep editing" }).click()
    await expect(discard).toBeHidden()
    await expect(dialog).toBeVisible()

    await dialog.getByRole("button", { name: "Cancel" }).click()
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Discard" })
      .click()
    await expect(dialog).toBeHidden()
  })

  test("discards a changed form on the new-group route with one question", async ({
    page,
  }) => {
    await page.goto("/app/groups/new")
    const dialog = page.getByRole("dialog", { name: "New group" })
    await expect(dialog).toBeVisible()
    await dialog.getByLabel("Name").fill("Discard me")
    await dialog.getByRole("button", { name: "Cancel" }).click()

    const discard = page.getByRole("alertdialog")
    await expect(
      discard.getByRole("heading", { name: "Discard this group?" })
    ).toBeVisible()
    await discard.getByRole("button", { name: "Discard" }).click()

    await expect(dialog).toBeHidden()
    await expect(page.getByRole("alertdialog")).toBeHidden()
    await expect(page).toHaveURL(/\/app\/groups$/)
  })

  test("@mobile opens a group from the bottom tabs", async ({ page }) => {
    await openApp(page)

    if (!isMobileViewport(page)) {
      await page
        .getByRole("navigation")
        .first()
        .getByRole("link", { name: "Maple Street" })
        .click()
    } else {
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Groups" })
        .click()
      await expect(
        page.getByRole("heading", { level: 1, name: "Groups" })
      ).toBeVisible()
      await page.getByRole("link", { name: /Maple Street/ }).click()
    }

    await expect(
      page.getByRole("heading", { name: "Maple Street" })
    ).toBeVisible()
    await expect(page.getByText("You owe Alex Chen $780.31")).toBeVisible()
  })
})
