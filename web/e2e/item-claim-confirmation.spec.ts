import { expect, test } from "@playwright/test"

import { openExpenseDetail } from "./support/expense"
import { type ApiGroup, apiJsonAs, signInAs } from "./support/harness"

test("creates an item claim checklist and pins it until that person confirms", async ({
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
    await editor.getByRole("button", { name: "equally", exact: true }).click()
    await editor.getByRole("button", { name: "Itemize", exact: true }).click()
    await editor.getByRole("button", { name: "Add item", exact: true }).click()
    await editor.getByRole("textbox", { name: "Item name" }).fill("Salad")
    await editor.getByRole("textbox", { name: "Salad amount" }).fill("8.00")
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
      name: "Items to confirm",
    })
    const samPending = sam.page.getByRole("region", {
      name: "Items to confirm",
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
    const salad = saladRow.getByRole("checkbox", { name: "I had this" })
    await expect(
      samDetail.getByText("Unclaimed", { exact: true })
    ).toBeVisible()
    await expect(salad).not.toBeChecked()
    await samDetail
      .getByRole("button", { name: "Claim options for Salad" })
      .click()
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
    await salad.click()
    await expect(salad).not.toBeChecked()
    await expect(
      saladRow.getByRole("img", { name: alex.person.name })
    ).toBeVisible()
    await samDetail.getByRole("button", { name: "Done claiming" }).click()
    await expect(
      samDetail.getByRole("button", { name: "Done claiming" })
    ).toBeHidden()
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
    await alexDetail.getByRole("button", { name: "More actions" }).click()
    await alex.page.getByRole("menuitem", { name: "Edit" }).click()
    const edit = alex.page.getByRole("dialog", { name: "Edit expense" })
    await expect(edit.getByRole("textbox", { name: "Item name" })).toHaveValue(
      "Salad"
    )
    await expect(
      edit.getByRole("checkbox", { name: /^Split with/ })
    ).toHaveCount(0)
  } finally {
    await Promise.allSettled([alex.context.close(), sam.context.close()])
  }
})
