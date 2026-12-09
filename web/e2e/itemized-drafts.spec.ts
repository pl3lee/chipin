import { expect, test } from "@playwright/test"

import {
  type ApiExpense,
  type ApiGroup,
  apiJsonAs,
  e2eFetch,
  signInAs,
} from "./support/harness"

test("people confirm their claims before the creator finishes the draft", async ({
  browser,
}) => {
  const alex = await signInAs(browser, "draft-alex@example.com", "Draft Alex")
  const sam = await signInAs(browser, "draft-sam@example.com", "Draft Sam")
  try {
    const group = await apiJsonAs<ApiGroup>(alex.token, "/v1/groups", {
      method: "POST",
      body: JSON.stringify({
        name: "Itemized trip",
        kind: "trip",
        default_currency: "USD",
        members: [{ name: sam.person.name, email: sam.person.email }],
      }),
    })
    const groupPath = `/app/groups/${group.id}`
    await alex.page.goto(groupPath)
    await expect(
      alex.page.getByRole("heading", { name: group.name })
    ).toBeVisible()
    await alex.page
      .getByRole("main")
      .locator("header")
      .filter({ has: alex.page.getByRole("heading", { name: group.name }) })
      .getByRole("button", { name: "Add expense", exact: true })
      .click()
    const editor = alex.page.getByRole("dialog", { name: "Add expense" })
    await editor
      .getByRole("textbox", { name: "Description" })
      .fill("Claimable dinner")
    await editor.getByRole("button", { name: "equally", exact: true }).click()
    await editor.getByRole("button", { name: "Itemize", exact: true }).click()
    await editor
      .getByRole("checkbox", { name: "Let people claim items" })
      .check()
    for (const [index, item] of [
      { name: "Pasta", amount: "6.00" },
      { name: "Salad", amount: "4.00" },
    ].entries()) {
      await editor.getByRole("button", { name: "Add item" }).click()
      await editor
        .getByRole("textbox", { name: "Item name" })
        .nth(index)
        .fill(item.name)
      await editor
        .getByRole("textbox", { name: `${item.name} amount` })
        .fill(item.amount)
    }
    await editor
      .getByRole("checkbox", { name: "Split among everyone" })
      .last()
      .check()
    await editor
      .getByRole("button", { name: "Save draft", exact: true })
      .click()
    const openDraft = (page: typeof alex.page) =>
      page.getByRole("button", { name: /Claimable dinner/ })
    await expect(openDraft(alex.page)).toContainText("1 of 2 items allocated")
    const ledgerPath = `/v1/expenses?group_id=${group.id}`
    expect(
      (await apiJsonAs<{ expenses: ApiExpense[] }>(alex.token, ledgerPath))
        .expenses
    ).toEqual([])

    await sam.page.goto(groupPath)
    await openDraft(alex.page).click()
    await openDraft(sam.page).click()
    const alexDraft = alex.page.getByRole("dialog", {
      name: "Claimable dinner",
    })
    const samDraft = sam.page.getByRole("dialog", { name: "Claimable dinner" })
    const doneClaiming = (dialog: typeof alexDraft) =>
      dialog.getByRole("button", { name: "Done claiming", exact: true })
    const finish = alexDraft.getByRole("button", { name: "Finish expense" })
    await expect(doneClaiming(alexDraft)).toBeEnabled()
    await expect(doneClaiming(samDraft)).toBeEnabled()
    await expect(finish).toBeDisabled()
    await expect(
      samDraft.getByRole("button", { name: "Finish expense" })
    ).toHaveCount(0)
    const finishWarning = alexDraft.getByRole("alert").filter({
      hasText: "Not all items have been claimed",
    })
    await expect(finishWarning).toBeHidden()

    const [dialogBox, totalBox, closeBox] = await Promise.all([
      alexDraft.boundingBox(),
      alexDraft.getByText("$10.00", { exact: true }).boundingBox(),
      alexDraft
        .getByRole("button", { name: "Close", exact: true })
        .boundingBox(),
    ])
    if (!dialogBox || !totalBox || !closeBox) {
      throw new Error(
        "The claim dialog, total, and close button must be visible"
      )
    }
    expect(
      dialogBox.x + dialogBox.width - totalBox.x - totalBox.width
    ).toBeGreaterThan(16)
    expect(totalBox.y).toBeGreaterThanOrEqual(closeBox.y + closeBox.height)

    const draftId = new URL(alex.page.url()).searchParams.get("itemized-draft")
    const draftPath = `/v1/groups/${group.id}/itemized-drafts/${draftId}`
    const assertFinishConflict = async () => {
      const { revision } = await apiJsonAs<{ revision: number }>(
        alex.token,
        draftPath
      )
      const response = await e2eFetch(`${draftPath}/finish`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${alex.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ revision }),
      })
      expect(response.status).toBe(409)
    }

    const alexSalad = alexDraft.getByRole("checkbox", { name: "Salad" })
    const samSalad = samDraft.getByRole("checkbox", { name: "Salad" })
    await expect(alexSalad).toBeChecked()
    await expect(samSalad).toBeChecked()
    await alexSalad.press("Space")
    await expect(alexSalad).not.toBeChecked()
    await expect(samDraft.getByText("You", { exact: true })).toBeVisible()
    await expect(samSalad).toBeChecked()

    await doneClaiming(samDraft).click()
    await expect(
      samDraft.getByRole("button", { name: "Confirmed", exact: true })
    ).toBeDisabled()
    await doneClaiming(alexDraft).click()
    await expect(alexDraft.getByText(/Everyone confirmed/)).toBeVisible()
    await expect(finish).toBeEnabled()
    await expect(finishWarning).toBeHidden()
    await finish.click()
    await expect(finishWarning).toBeVisible()
    await expect(alex.page).toHaveURL(/[?&]itemized-draft=/)

    await alexDraft.getByRole("checkbox", { name: "Pasta" }).press("Space")
    await expect(
      alexDraft.getByRole("checkbox", { name: "Pasta" })
    ).toBeChecked()
    await expect(alexDraft.getByText(/1 person still to confirm/)).toBeVisible()
    await expect(finishWarning).toBeHidden()
    await expect(finish).toBeDisabled()
    await assertFinishConflict()

    await doneClaiming(alexDraft).click()
    await expect(finish).toBeEnabled()
    await expect(alex.page).toHaveURL(/[?&]itemized-draft=/)
    expect(
      (await apiJsonAs<{ expenses: ApiExpense[] }>(alex.token, ledgerPath))
        .expenses
    ).toEqual([])

    await finish.click()
    await expect(alex.page).toHaveURL(/[?&]expense=/)
    await expect(
      alex.page.getByRole("heading", { name: "Claimable dinner" })
    ).toBeVisible()
    const { expenses } = await apiJsonAs<{ expenses: ApiExpense[] }>(
      alex.token,
      ledgerPath
    )
    expect(expenses).toHaveLength(1)
    expect(
      expenses[0]?.shares.map((share) => [share.person.id, share.owed_minor])
    ).toEqual(
      expect.arrayContaining([
        [alex.person.id, 600],
        [sam.person.id, 400],
      ])
    )
    await expect(
      alex.page.getByRole("heading", { name: "Waiting for claims" })
    ).not.toBeVisible()
  } finally {
    await Promise.allSettled([alex.context.close(), sam.context.close()])
  }
})
