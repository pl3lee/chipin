import { expect, type Locator, type Page, test } from "@playwright/test"

import { expectToast, openApp, seededGroup } from "./support/app"
import { todayIso } from "./support/dates"
import { openExpenseDetail } from "./support/expense"
import {
  type ApiGroup,
  createItemizedExpense,
  devApi,
  resetSeed,
} from "./support/harness"

const groupName = "Sunday suppers"

test.beforeAll(async () => {
  await resetSeed()
})

const memberId = (group: ApiGroup, name: string) => {
  const member = (group.members ?? []).find(
    (candidate) => candidate.name === name
  )
  if (!member) {
    throw new Error(`the seed has no member named "${name}"`)
  }
  return member.id
}

// Two of the three lines start unclaimed, so Sam carries them until someone
// claims them, and the third is mine.
const openBill = async (description: string) => {
  const group = await seededGroup(groupName)
  const me = await devApi.me()
  await createItemizedExpense({
    currency: group.default_currency,
    date: todayIso(),
    description,
    extrasMinor: 560,
    groupId: group.id,
    items: [
      { amountMinor: 2400, name: "Pasta", personIds: [me.id] },
      { amountMinor: 2000, name: "Risotto", personIds: [] },
      { amountMinor: 1200, name: "Wine", personIds: [] },
    ],
    payerId: memberId(group, "Sam Rivera"),
  })
  return group
}

const line = (detail: Locator, name: string) =>
  detail.getByRole("listitem").filter({ hasText: name })

const shareLine = (detail: Locator) =>
  detail.locator("p").filter({ hasText: "Your share so far" })

const unclaimedSummary = (detail: Locator, count: number) =>
  detail.getByText(
    `${count} of 3 lines unclaimed · they count toward Sam Rivera until claimed`
  )

const claimFor = async (page: Page, detail: Locator, name: string) => {
  await line(detail, name)
    .getByRole("button", { name: `Claim options for ${name}` })
    .click()
  await page.getByRole("menuitemcheckbox", { name: "Grandma" }).click()
}

test.describe("item claims", () => {
  test("claims a line, unclaims it, and claims one for a placeholder", async ({
    page,
  }) => {
    const group = await openBill("E2E claim dinner")
    await openApp(page, `/app/groups/${group.id}`)

    const row = page.getByRole("link", { name: /E2E claim dinner/ }).first()
    await expect(row).toContainText("2 to claim")

    const detail = await openExpenseDetail(page, "E2E claim dinner")
    await expect(detail.getByRole("heading", { name: "Items" })).toBeVisible()
    await expect(unclaimedSummary(detail, 2)).toBeVisible()
    await expect(shareLine(detail)).toContainText("$26.40")

    const risotto = line(detail, "Risotto")
    await expect(risotto.getByText("Unclaimed")).toBeVisible()
    await risotto.getByRole("checkbox", { name: "I had this" }).click()
    await expect(unclaimedSummary(detail, 1)).toBeVisible()
    await expect(shareLine(detail)).toContainText("$48.40")

    await risotto.getByRole("checkbox", { name: "I had this" }).click()
    await expect(unclaimedSummary(detail, 2)).toBeVisible()
    await expect(shareLine(detail)).toContainText("$26.40")

    const wineTop = (await line(detail, "Wine").boundingBox())?.y
    await claimFor(page, detail, "Wine")
    await expect(
      detail
        .locator("section")
        .filter({ has: page.getByRole("heading", { name: /^Split/ }) })
        .getByText("Grandma")
    ).toBeVisible()
    await expect(
      line(detail, "Wine").getByRole("img", { name: "Grandma" })
    ).toBeVisible()
    await expect(unclaimedSummary(detail, 1)).toBeVisible()
    await expect(shareLine(detail)).toContainText("$26.40")
    expect((await line(detail, "Wine").boundingBox())?.y).toBe(wineTop)

    await detail.getByRole("button", { name: "Close" }).first().click()
    await expect(
      page.getByRole("link", { name: /E2E claim dinner/ }).first()
    ).toContainText("1 to claim")
  })

  test("names the person a line was claimed for in the history", async ({
    page,
  }) => {
    const group = await openBill("E2E claimed for")
    await openApp(page, `/app/groups/${group.id}`)

    const detail = await openExpenseDetail(page, "E2E claimed for")
    await claimFor(page, detail, "Wine")
    await expect(
      line(detail, "Wine").getByRole("img", { name: "Grandma" })
    ).toBeVisible()

    await detail.getByRole("button", { name: "Show history" }).click()
    await expect(detail.getByText(/claimed Wine for Grandma/)).toBeVisible()
  })

  test("keeps the claims when the editor saves the expense", async ({
    page,
  }) => {
    const group = await openBill("E2E keep the claim")
    await openApp(page, `/app/groups/${group.id}`)

    const detail = await openExpenseDetail(page, "E2E keep the claim")
    await claimFor(page, detail, "Wine")
    await expect(
      line(detail, "Wine").getByRole("img", { name: "Grandma" })
    ).toBeVisible()
    await detail.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Edit" }).click()

    const dialog = page.getByRole("dialog", { name: "Edit expense" })
    await expect(dialog).toBeVisible()
    await expect(
      dialog.getByRole("textbox", { name: "Item name" }).first()
    ).toBeVisible()
    await expect(dialog.getByText("Unclaimed", { exact: true })).toHaveCount(0)
    await expect(
      dialog.getByText(
        "Unclaimed lines count toward the payer until someone claims them."
      )
    ).toBeVisible()

    await dialog.getByRole("button", { name: "Save", exact: true }).click()
    await expectToast(page, "Saved E2E keep the claim")

    const reopened = await openExpenseDetail(page, "E2E keep the claim")
    await expect(
      line(reopened, "Pasta").getByRole("img", { name: "Dev User" })
    ).toBeVisible()
    await expect(
      line(reopened, "Wine").getByRole("img", { name: "Grandma" })
    ).toBeVisible()
    await expect(unclaimedSummary(reopened, 1)).toBeVisible()
  })

  test("refuses to save a repeating expense with unclaimed lines", async ({
    page,
  }) => {
    const group = await openBill("E2E repeating claim")
    await openApp(page, `/app/groups/${group.id}`)

    const detail = await openExpenseDetail(page, "E2E repeating claim")
    await detail.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Edit" }).click()

    const dialog = page.getByRole("dialog", { name: "Edit expense" })
    await expect(dialog).toBeVisible()
    await dialog.getByRole("button", { name: "More" }).click()
    await dialog.getByLabel("Repeats").selectOption({ label: "Monthly" })
    await dialog.getByRole("button", { name: "Save", exact: true }).click()

    await expect(
      dialog
        .locator("#expense-repeat")
        .getByText("a repeating expense cannot have unclaimed lines")
    ).toBeVisible()
    await expect(dialog).toBeVisible()
  })

  test("@mobile claims a line from the expense detail", async ({ page }) => {
    const group = await openBill("E2E phone claim")
    await openApp(page, `/app/groups/${group.id}`)

    const detail = await openExpenseDetail(page, "E2E phone claim")
    await expect(unclaimedSummary(detail, 2)).toBeVisible()

    await line(detail, "Risotto")
      .getByRole("checkbox", { name: "I had this" })
      .click()
    await expect(unclaimedSummary(detail, 1)).toBeVisible()
    await expect(shareLine(detail)).toContainText("$48.40")
  })
})
