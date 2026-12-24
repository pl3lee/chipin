import { expect, type Page, test } from "@playwright/test"

import { expectToast, groupPath, openApp, seededExpense } from "./support/app"
import {
  addExpenseInGroup,
  choosePeople,
  fillExpense,
  openDirectEditor,
  openEditorInGroup,
  openExpenseDetail,
  saveExpense,
} from "./support/expense"
import { resetSeed } from "./support/harness"

const fixtures = new URL("./fixtures/", import.meta.url).pathname

test.beforeAll(async () => {
  await resetSeed()
})

const openMapleDetail = async (page: Page, description: string) => {
  await openApp(page, await groupPath("Maple Street"))
  return await openExpenseDetail(page, description)
}

test.describe("expenses", () => {
  test("adds an expense split equally and shows it in the list and detail", async ({
    page,
  }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E equal lunch",
      split: { method: "equal" },
    })

    const row = page.getByRole("link", { name: /E2E equal lunch/ }).first()
    await expect(row).toContainText("You paid $30.00")
    await expect(row).toContainText("You lent")
    await expect(row).toContainText("$15.00")

    const detail = await openExpenseDetail(page, "E2E equal lunch")
    await expect(
      detail.getByRole("heading", { name: /Split\s*equally/ })
    ).toBeVisible()
    await expect(detail.getByText("$15.00").first()).toBeVisible()
  })

  test("splits by exact amounts", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E exact dinner",
      split: {
        method: "exact",
        values: [
          { person: "You", value: "10.00" },
          { person: "Alex Chen", value: "20.00" },
        ],
      },
    })

    const detail = await openMapleDetail(page, "E2E exact dinner")
    await expect(
      detail.getByRole("heading", { name: /Split\s*by exact amounts/ })
    ).toBeVisible()
    await expect(detail.getByText("$10.00").first()).toBeVisible()
    await expect(detail.getByText("$20.00").first()).toBeVisible()
  })

  test("splits by percent", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E percent taxi",
      split: {
        method: "percent",
        values: [
          { person: "You", value: "25" },
          { person: "Alex Chen", value: "75" },
        ],
      },
    })

    const detail = await openMapleDetail(page, "E2E percent taxi")
    await expect(
      detail.getByRole("heading", { name: /Split\s*by percent/ })
    ).toBeVisible()
    await expect(detail.getByText("$7.50").first()).toBeVisible()
    await expect(detail.getByText("$22.50").first()).toBeVisible()
  })

  test("splits by shares", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E shares groceries",
      split: {
        method: "shares",
        values: [
          { person: "You", value: "1" },
          { person: "Alex Chen", value: "3" },
        ],
      },
    })

    const detail = await openMapleDetail(page, "E2E shares groceries")
    await expect(
      detail.getByRole("heading", { name: /Split\s*by shares/ })
    ).toBeVisible()
    await expect(detail.getByText("$7.50").first()).toBeVisible()
    await expect(detail.getByText("$22.50").first()).toBeVisible()
  })

  test("splits by adjustment", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E adjusted takeaway",
      split: {
        method: "adjustment",
        values: [
          { person: "You", value: "5.00" },
          { person: "Alex Chen", value: "-5.00" },
        ],
      },
    })

    const detail = await openMapleDetail(page, "E2E adjusted takeaway")
    await expect(
      detail.getByRole("heading", { name: /Split\s*by adjustment/ })
    ).toBeVisible()
    await expect(detail.getByText("$20.00").first()).toBeVisible()
    await expect(detail.getByText("$10.00").first()).toBeVisible()
  })

  test("splits by itemized lines with tax and tip", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "33",
      description: "E2E itemized dinner",
      split: {
        extras: "3",
        items: [
          { amount: "20.00", name: "Pasta", people: ["You", "Alex Chen"] },
          { amount: "10.00", name: "Wine", people: ["Alex Chen"] },
        ],
        method: "itemized",
      },
    })

    const detail = await openMapleDetail(page, "E2E itemized dinner")
    await detail.getByRole("button", { name: "Claim for… · Pasta" }).click()
    await page.getByRole("menuitem", { name: "Everyone", exact: true }).click()
    await expect(detail.getByText(/1 of 2 lines unclaimed/)).toBeVisible()
    await detail.getByRole("button", { name: "Claim for… · Wine" }).click()
    await page.getByRole("menuitemcheckbox", { name: "Alex Chen" }).click()
    await expect(detail.getByText(/of 2 lines unclaimed/)).toBeHidden()
    await expect(
      detail.getByRole("heading", { name: /Split\s*by item/ })
    ).toBeVisible()
    await expect(detail.getByRole("heading", { name: "Items" })).toBeVisible()
    await expect(detail.getByText("Pasta")).toBeVisible()
    await expect(detail.getByText("Wine")).toBeVisible()
    await expect(detail.getByText("Tax, tip & fees")).toBeVisible()
    await expect(detail.getByText("$3.00")).toBeVisible()
  })

  test("records an expense paid by more than one person", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E split bill",
      payers: [
        { amount: "20.00", person: "Dev User" },
        { amount: "10.00", person: "Alex Chen" },
      ],
      split: { method: "equal" },
    })

    const detail = await openMapleDetail(page, "E2E split bill")
    const payers = detail.locator("section").filter({ hasText: "Paid by" })
    await expect(payers.getByText("You paid")).toBeVisible()
    await expect(payers.getByText("Alex Chen paid")).toBeVisible()
    await expect(payers.getByText("$20.00")).toBeVisible()
    await expect(payers.getByText("$10.00")).toBeVisible()

    await openApp(page, await groupPath("Maple Street"))
    const row = page.getByRole("link", { name: /E2E split bill/ }).first()
    await expect(row).toContainText("Alex Chen paid")
    await expect(row).toContainText("$5.00")
  })

  test("keeps notes on the expense detail", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "12",
      description: "E2E noted coffee",
      notes: "Oat milk was extra.",
    })

    const detail = await openMapleDetail(page, "E2E noted coffee")
    await expect(detail.getByRole("heading", { name: "Notes" })).toBeVisible()
    await expect(detail.getByText("Oat milk was extra.")).toBeVisible()
  })

  test("uploads an image receipt and shows it on the detail", async ({
    page,
  }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "40",
      description: "E2E receipt image",
      receiptFile: `${fixtures}receipt.png`,
    })

    const detail = await openMapleDetail(page, "E2E receipt image")
    await expect(
      detail.getByRole("heading", { name: "Receipt", exact: true })
    ).toBeVisible()
    await expect(detail.getByRole("img", { name: "Receipt" })).toBeVisible()
  })

  test("uploads a PDF receipt and links to it", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "41",
      description: "E2E receipt pdf",
      receiptFile: `${fixtures}receipt.pdf`,
    })

    const detail = await openMapleDetail(page, "E2E receipt pdf")
    await expect(
      detail.getByRole("heading", { name: "Receipt", exact: true })
    ).toBeVisible()
    await expect(
      detail.getByRole("link", { name: "Open receipt" })
    ).toBeVisible()
  })

  test("guesses the category from the description", async ({ page }) => {
    await openEditorInGroup(page, "Maple Street")
    const dialog = page.getByRole("dialog", { name: "Add expense" })
    await dialog.getByLabel("Description").fill("Uber ride home")
    await dialog.getByRole("textbox", { name: /^Amount in/ }).fill("24")
    await expect(
      dialog.getByRole("button", { name: "Category: Taxi" })
    ).toBeVisible()
    await saveExpense(page, "Added Uber ride home · $24.00")

    await expect(
      page
        .getByRole("link", { name: /Uber ride home/ })
        .first()
        .getByRole("img", { name: "Taxi" })
    ).toBeVisible()
  })

  test("adds a comment to an expense", async ({ page }) => {
    const expense = await seededExpense("Taberna do Mar dinner")
    await openApp(page, "/app/expenses")
    const detail = await openExpenseDetail(page, expense.description)

    const deleteComment = detail.getByRole("button", {
      name: "Delete comment",
    })
    await expect(detail.getByRole("heading", { name: /Comments/ })).toHaveText(
      /^Comments\s*2$/
    )
    const deletableBefore = await deleteComment.count()

    await detail
      .getByRole("textbox", { name: "Add a comment" })
      .fill("Great value.")
    await detail.getByRole("button", { name: "Send comment" }).click()

    // The optimistic comment and the confirmed one can both be on screen for a
    // frame, so match either copy; the delete button below proves the server
    // accepted it.
    await expect(detail.getByText("Great value.").first()).toBeVisible()
    await expect(
      detail.getByRole("heading", { name: /Comments/ })
    ).toContainText("3")
    await expect(deleteComment).toHaveCount(deletableBefore + 1)

    await deleteComment.last().click()
    await expect(detail.getByText("Great value.")).toHaveCount(0)
    await expect(
      detail.getByRole("heading", { name: /Comments/ })
    ).toContainText("2")
    await expect(deleteComment).toHaveCount(deletableBefore)
  })

  test("shows the expense history timeline", async ({ page }) => {
    const expense = await seededExpense("Taberna do Mar dinner")
    await openApp(page, "/app/expenses")
    const detail = await openExpenseDetail(page, expense.description)

    await detail.getByRole("button", { name: "Show history" }).click()

    await expect(
      detail.getByRole("button", { name: "Hide history" })
    ).toBeVisible()
    await expect(
      detail.getByText("added", { exact: false }).first()
    ).toBeVisible()
  })

  test("edits an expense", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "30",
      description: "E2E edit me",
    })

    await openApp(page, await groupPath("Maple Street"))
    const detail = await openExpenseDetail(page, "E2E edit me")
    await detail.getByRole("button", { name: "Edit", exact: true }).click()

    const dialog = page.getByRole("dialog", { name: "Edit expense" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel("Description")).toHaveValue("E2E edit me")
    await dialog.getByRole("textbox", { name: /^Amount in/ }).fill("40")
    await saveExpense(page, "Saved E2E edit me · $40.00", "Edit expense")

    await expect(
      page.getByRole("link", { name: /E2E edit me/ }).first()
    ).toContainText("You paid $40.00")
  })

  test("duplicates an expense", async ({ page }) => {
    await openApp(page, await groupPath("Maple Street"))
    const detail = await openExpenseDetail(page, "Household supplies")
    const sourceId = new URL(page.url()).searchParams.get("expense")
    expect(sourceId).toBeTruthy()
    await detail.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Duplicate" }).click()

    const dialog = page.getByRole("dialog", { name: "Duplicate expense" })
    await expect(dialog).toBeVisible()
    await expect(dialog.getByLabel("Description")).toHaveValue(
      "Household supplies"
    )
    await saveExpense(page, "Added Household supplies", "Duplicate expense")

    await expect(
      page.getByRole("dialog", { name: "Household supplies" })
    ).toBeVisible()
    await expect(page).toHaveURL(/expense=/)
    const copyId = new URL(page.url()).searchParams.get("expense")
    expect(copyId).toBeTruthy()
    expect(copyId).not.toBe(sourceId)
    await page.goBack()
    await expect(page).toHaveURL(new RegExp(`expense=${sourceId}`))
    await expect(
      page.getByRole("dialog", { name: "Household supplies" })
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(
      page.getByRole("link", { name: /Household supplies/ })
    ).toHaveCount(2)
  })

  test("deletes an expense with undo", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "17",
      description: "E2E delete me",
    })

    const detail = await openExpenseDetail(page, "E2E delete me")
    await detail.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await expectToast(page, "Expense deleted")
    await page
      .locator("[data-sonner-toast]")
      .filter({ hasText: "Expense deleted" })
      .getByRole("button", { name: "Undo" })
      .click()
    await expectToast(page, "Expense restored")
    await expect(
      page.getByRole("link", { name: /E2E delete me/ })
    ).toBeVisible()
  })

  test("restores a deleted expense from the search list", async ({ page }) => {
    await addExpenseInGroup(page, "Maple Street", {
      amount: "18",
      description: "E2E restore me",
    })
    const detail = await openExpenseDetail(page, "E2E restore me")
    await detail.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await expectToast(page, "Expense deleted")

    await openApp(page, "/app/expenses")
    await page.getByRole("button", { name: "Filters" }).click()
    await page.getByRole("checkbox", { name: "Include deleted" }).click()
    await page.keyboard.press("Escape")

    await expect(
      page.getByText("In the bin", { exact: true }).first()
    ).toBeVisible()
    await page
      .getByRole("link", { name: /E2E restore me/ })
      .first()
      .click()
    const deletedDetail = page.getByRole("dialog", { name: "E2E restore me" })
    await deletedDetail.getByRole("button", { name: "Restore" }).last().click()

    await expectToast(page, "Expense restored")
  })

  test("clears search and filters independently and explains reversed dates", async ({
    page,
  }) => {
    await openApp(
      page,
      "/app/expenses?q=zzznomatchingexpense&from=2026-10-02&to=2026-10-01"
    )
    await expect(page.getByRole("alert")).toHaveText(
      "The To date must be on or after the From date."
    )
    await expect(page.getByText("No matching expenses")).toHaveCount(0)
    await expect(page.getByText("Looking for a person?")).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Filter by people" })
    ).toBeVisible()
    await page.getByRole("button", { name: "More actions" }).click()
    await expect(
      page.getByRole("menuitem", { name: "Export CSV" })
    ).toBeDisabled()
    await page.keyboard.press("Escape")

    const search = page.getByRole("textbox", { name: "Search expenses" })
    await page
      .getByRole("button", { name: "Clear filters", exact: true })
      .click()
    await expect(search).toHaveValue("zzznomatchingexpense")
    await expect(page.getByText("No matching expenses")).toBeVisible()
    await page
      .getByRole("button", { name: "Clear search", exact: true })
      .click()
    await expect(search).toHaveValue("")
    await expect(
      page.getByRole("link", { name: /Movie night snacks/ })
    ).toBeVisible()
  })

  test("adds a direct expense with a friend", async ({ page }) => {
    await openDirectEditor(page)
    await choosePeople(page, ["Jordan Blake"])
    await fillExpense(page, {
      amount: "50",
      description: "E2E direct cinema",
    })
    await saveExpense(page, "Added E2E direct cinema · $50.00")

    await openApp(page, "/app/expenses")
    const directRow = page
      .getByRole("link", { name: /E2E direct cinema/ })
      .first()
    await expect(directRow).toContainText("You lent")
    await expect(directRow).toContainText("$25.00")
  })

  test("@mobile adds an expense from the phone's floating button", async ({
    page,
  }) => {
    await openApp(page, "/app")

    const viewport = page.viewportSize()
    if ((viewport?.width ?? 1440) < 1024) {
      await page.getByRole("button", { name: "Add expense" }).click()
      const dialog = page.getByRole("dialog", { name: "Add expense" })
      await expect(dialog).toBeVisible()
      const picker = dialog.getByRole("textbox", {
        name: "With people or groups",
      })
      await picker.fill("Maple Street")
      await dialog
        .getByRole("button", { name: /Maple Street/ })
        .first()
        .click()
      await fillExpense(page, {
        amount: "11",
        description: "E2E mobile snack",
      })
      await saveExpense(page, "Added E2E mobile snack · $11.00")
    } else {
      await addExpenseInGroup(page, "Maple Street", {
        amount: "11",
        description: "E2E mobile snack",
      })
    }

    await expectToast(page, "Added E2E mobile snack · $11.00")
  })
})
