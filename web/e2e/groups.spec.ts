import { expect, test } from "@playwright/test"

import {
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
      page.getByRole("link", {
        name: /Home Maple Street 2 people You owe \$780\.31/,
      })
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: /Other Sunday suppers 5 people You owe \$386\.21/,
      })
    ).toBeVisible()
    await expect(
      page.getByRole("link", {
        name: /Trip Lisbon trip 5 people You're owed €127\.73/,
      })
    ).toBeVisible()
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

    const people = dialog.getByPlaceholder(
      "Search people, or add someone by name"
    )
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
    await expect(page).toHaveURL(/\/app\/groups\/[0-9a-f-]+$/)
    await expect(page.getByText("2 people")).toBeVisible()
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
    await page.getByRole("button", { name: "More group actions" }).click()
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
    await page.getByRole("button", { name: "More group actions" }).click()
    await page.getByRole("menuitem", { name: "Balances & totals" }).click()
    await expect(
      page.getByText("Each expense creates a debt back to whoever paid it.")
    ).toBeVisible()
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
    await expect(page.getByText(/Changes \d+ balances?\./)).toBeVisible()

    await page.getByRole("button", { name: "Preview" }).click()
    await expect(page.getByText("Debts after this change")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Keep every pair" })
    ).toBeVisible()
    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page.getByText("Debts after this change")).toHaveCount(0)
  })

  test("archives a group and unarchives it again", async ({ page }) => {
    await openApp(page, await groupPath("Lisbon trip"))

    await page.getByRole("button", { name: "More group actions" }).click()
    await page.getByRole("menuitem", { name: "Archive group" }).click()
    await expectToast(page, "Group archived.")
    await expect(page.getByText("Archived", { exact: true })).toBeVisible()

    await openApp(page, "/app/groups")
    await expect(page.getByRole("link", { name: /Lisbon trip/ })).toBeHidden()

    await openApp(page, await groupPath("Lisbon trip"))
    await page.getByRole("button", { name: "More group actions" }).click()
    await page.getByRole("menuitem", { name: "Unarchive group" }).click()
    await expectToast(page, "Group unarchived.")
    await expect(page.getByText("Archived", { exact: true })).toBeHidden()
  })

  test("deletes an empty group", async ({ page }) => {
    await openApp(page, "/app/groups")
    await page.getByRole("button", { name: "New group" }).click()
    const create = page.getByRole("dialog", { name: "New group" })
    await create.getByLabel("Name").fill("Temporary group")
    await create.getByRole("button", { name: "Create group" }).click()
    await expectToast(page, "Temporary group created.")
    await expect(page).toHaveURL(/\/app\/groups\/[0-9a-f-]+$/)

    await page.getByRole("button", { name: "More group actions" }).click()
    await page.getByRole("menuitem", { name: "Settings" }).click()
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
