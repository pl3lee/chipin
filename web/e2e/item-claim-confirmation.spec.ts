import { expect, test } from "@playwright/test"

import { openExpenseDetail } from "./support/expense"
import { type ApiGroup, apiJsonAs, signInAs } from "./support/harness"

test("creates an item claim checklist and pins it until that person answers", async ({
  browser,
}) => {
  const alex = await signInAs(
    browser,
    "claims-editor@example.com",
    "Claim Alex"
  )
  const sam = await signInAs(browser, "claims-tester@example.com", "Claim Sam")
  try {
    const group = await apiJsonAs<ApiGroup>(alex.token, "/v1/groups", {
      method: "POST",
      body: JSON.stringify({
        name: "Receipt testing",
        kind: "trip",
        default_currency: "USD",
        members: [{ name: sam.person.name, email: sam.person.email }],
      }),
    })
    const groupPath = `/app/groups/${group.id}`
    await alex.page.goto(groupPath)
    await alex.page
      .getByRole("main")
      .locator("header")
      .filter({ has: alex.page.getByRole("heading", { name: group.name }) })
      .getByRole("button", { name: "Add expense", exact: true })
      .click()
    const editor = alex.page.getByRole("dialog", { name: "Add expense" })
    await editor
      .getByRole("textbox", { name: "Description" })
      .fill("Dinner for claiming")
    await editor
      .getByRole("button", { name: "Split equally", exact: true })
      .click()
    await editor.getByRole("button", { name: "Itemize", exact: true }).click()
    await editor.getByRole("button", { name: "Add item", exact: true }).click()
    await editor.getByRole("textbox", { name: "Item name" }).fill("Salad")
    await editor.getByRole("textbox", { name: "Salad amount" }).fill("8.00")
    await editor.getByRole("button", { name: "Add item", exact: true }).click()
    await editor.getByRole("textbox", { name: "Item name" }).last().fill("Soup")
    await editor.getByRole("textbox", { name: "Soup amount" }).fill("6.00")
    await expect(editor.getByText("Unclaimed", { exact: true })).toBeHidden()
    await expect(
      editor.getByRole("checkbox", { name: "Let people claim items" })
    ).toHaveCount(0)
    await expect(
      editor.getByRole("checkbox", { name: /^Split with/ })
    ).toHaveCount(0)
    await expect(
      editor.getByRole("button", { name: "Split among everyone" })
    ).toHaveCount(0)
    await editor.getByRole("button", { name: "Save", exact: true }).click()
    await expect(editor).toBeHidden()

    const alexPending = alex.page.getByRole("region", {
      name: "Items to claim",
    })
    const samPending = sam.page.getByRole("region", {
      name: "Items to claim",
    })
    await expect(
      alexPending.getByRole("link", { name: /Dinner for claiming/ })
    ).toBeVisible()
    await sam.page.goto(groupPath)
    await expect(
      samPending.getByRole("link", { name: /Dinner for claiming/ })
    ).toBeVisible()

    const samDetail = await openExpenseDetail(sam.page, "Dinner for claiming")
    const saladRow = samDetail
      .getByRole("listitem")
      .filter({ hasText: "Salad" })
    const salad = saladRow.getByRole("checkbox", { name: "I had this · Salad" })
    await expect(saladRow.getByText("Unclaimed", { exact: true })).toBeVisible()
    await expect(salad).not.toBeChecked()
    await samDetail.getByRole("button", { name: "Claim for… · Salad" }).click()
    const claimFor = sam.page.getByRole("group", { name: "Claim for…" })
    const everyone = claimFor.getByRole("menuitem", {
      name: "Everyone",
      exact: true,
    })
    await expect(everyone.locator("svg")).toBeVisible()
    await expect(
      claimFor
        .getByRole("menuitemcheckbox", { name: alex.person.name, exact: true })
        .locator("[aria-hidden='true'] [role='img']")
    ).toBeVisible()
    await everyone.click()
    await expect(salad).toBeChecked()
    await expect(
      saladRow.getByRole("img", { name: alex.person.name })
    ).toBeVisible()
    await expect(
      samDetail.getByRole("button", { name: "Nothing else is mine" })
    ).toBeVisible()
    await salad.click()
    await expect(salad).not.toBeChecked()
    await expect(
      saladRow.getByRole("img", { name: alex.person.name })
    ).toBeVisible()
    await samDetail
      .getByRole("button", { name: "None of these are mine" })
      .click()
    await expect(
      samDetail.getByText("You said none of these are yours.")
    ).toBeVisible()
    await sam.page.goto(groupPath)
    await expect(
      samPending.getByRole("link", { name: /Dinner for claiming/ })
    ).toHaveCount(0)
    await expect(
      sam.page.getByRole("link", { name: /Dinner for claiming/ })
    ).toBeVisible()
    await expect(
      alexPending.getByRole("link", { name: /Dinner for claiming/ })
    ).toBeVisible()

    const alexDetail = await openExpenseDetail(alex.page, "Dinner for claiming")
    await alexDetail
      .getByRole("checkbox", { name: "I had this · Soup" })
      .click()
    await expect(alexDetail.getByText("Saved", { exact: true })).toBeVisible()
    await expect(alexDetail.getByRole("button", { name: /mine$/ })).toHaveCount(
      0
    )
    await alexDetail.getByRole("button", { name: "Edit", exact: true }).click()
    const edit = alex.page.getByRole("dialog", { name: "Edit expense" })
    await expect(
      edit.getByRole("textbox", { name: "Item name" }).first()
    ).toHaveValue("Salad")
    await expect(
      edit.getByRole("checkbox", { name: /^Split with/ })
    ).toHaveCount(0)
  } finally {
    await Promise.allSettled([alex.context.close(), sam.context.close()])
  }
})
