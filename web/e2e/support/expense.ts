import { expect, type Locator, type Page } from "@playwright/test"

import { expectToast, groupPath, openApp } from "./app"

export type SplitDraft =
  | { method: "equal" }
  | {
      method: "exact" | "adjustment"
      values: { person: string; value: string }[]
    }
  | {
      method: "percent" | "shares"
      values: { person: string; value: string }[]
    }
  | {
      method: "itemized"
      items: { amount: string; name: string; people: string[] }[]
      extras?: string
    }

export type ExpenseDraft = {
  amount: string
  description: string
  notes?: string
  payers?: { amount: string; person: string }[]
  people?: string[]
  receiptFile?: string
  repeat?: string
  split?: SplitDraft
}

const methodControls: Record<SplitDraft["method"], string> = {
  adjustment: "Adjust",
  equal: "Equally",
  exact: "Exact",
  itemized: "Itemize",
  percent: "Percent",
  shares: "Shares",
}

const _methodSentences: Record<SplitDraft["method"], string> = {
  adjustment: "by adjustment",
  equal: "equally",
  exact: "by exact amounts",
  itemized: "by item",
  percent: "by percent",
  shares: "by shares",
}

export const openEditorInGroup = async (page: Page, groupName: string) => {
  await openApp(page, await groupPath(groupName))
  await page.getByRole("button", { name: "Add expense", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Add expense" })
  await expect(dialog).toBeVisible()
  return dialog
}

export const openDirectEditor = async (page: Page) => {
  await openApp(page)
  await page.keyboard.press("n")
  const dialog = page.getByRole("dialog", { name: "Add expense" })
  await expect(dialog).toBeVisible()
  return dialog
}

export const choosePeople = async (page: Page, people: string[]) => {
  const dialog = page.getByRole("dialog", { name: "Add expense" })
  const picker = dialog.getByRole("textbox", { name: "With people or groups" })
  for (const person of people) {
    await picker.fill(person)
    await dialog
      .getByRole("button", { name: new RegExp(person) })
      .first()
      .click()
  }
}

const fillSplit = async (_page: Page, dialog: Locator, split: SplitDraft) => {
  await dialog
    .getByRole("button", {
      name: /^Split (equally|by exact amounts|by percent|by shares|by adjustment|by item)$/,
    })
    .click()
  await dialog
    .getByRole("button", { name: methodControls[split.method], exact: true })
    .click()

  if (split.method === "exact" || split.method === "adjustment") {
    for (const entry of split.values) {
      await dialog
        .getByRole("textbox", { name: `${entry.person} split value` })
        .fill(entry.value)
    }
  }
  if (split.method === "percent" || split.method === "shares") {
    for (const entry of split.values) {
      await dialog
        .getByRole("textbox", { name: `${entry.person} split value` })
        .fill(entry.value)
    }
  }
  if (split.method === "itemized") {
    for (const [index, item] of split.items.entries()) {
      await dialog.getByRole("button", { name: "Add item" }).click()
      await dialog
        .getByRole("textbox", { name: "Item name" })
        .nth(index)
        .fill(item.name)
      await dialog
        .getByRole("textbox", { name: `${item.name} amount` })
        .fill(item.amount)
      // Editors that require assignees still preselect the included people.
      const participants = await dialog
        .getByRole("checkbox", { name: /^Split with / })
        .evaluateAll((checkboxes) =>
          checkboxes.map((checkbox) =>
            (checkbox.getAttribute("aria-label") ?? "").replace(
              "Split with ",
              ""
            )
          )
        )
      for (const person of participants) {
        // The assignee toggle's accessible name is the avatar label plus the
        // display name, e.g. "Alex Chen Alex Chen".
        const toggle = dialog
          .getByRole("button", { name: new RegExp(`(^| )${person}$`) })
          .nth(index)
        const assigned = (await toggle.getAttribute("aria-pressed")) === "true"
        if (assigned !== item.people.includes(person)) {
          await toggle.click()
        }
      }
    }
    if (split.extras) {
      await dialog.getByLabel("Tax, tip & fees").fill(split.extras)
    }
  }
  await expect(
    dialog.getByRole("button", {
      name: methodControls[split.method],
      exact: true,
    })
  ).toHaveAttribute("aria-pressed", "true")
}

export const fillExpense = async (page: Page, draft: ExpenseDraft) => {
  const dialog = page.getByRole("dialog", { name: "Add expense" })
  await dialog.getByLabel("Description").fill(draft.description)
  await dialog.getByRole("textbox", { name: /^Amount in/ }).fill(draft.amount)

  if (draft.payers && draft.payers.length > 0) {
    await dialog
      .getByRole("button", { name: "Paid by you", exact: true })
      .click()
    await dialog.getByRole("button", { name: "Multiple people" }).click()
    for (const payer of draft.payers) {
      await dialog
        .getByRole("textbox", { name: `${payer.person} paid` })
        .fill(payer.amount)
    }
  }

  if (draft.split) {
    await fillSplit(page, dialog, draft.split)
  }

  if (draft.notes || draft.receiptFile || draft.repeat) {
    const more = dialog.getByRole("button", { name: "More" })
    if ((await more.getAttribute("aria-expanded")) !== "true") {
      await more.click()
    }
  }
  if (draft.notes) {
    await dialog.getByLabel("Notes").fill(draft.notes)
  }
  if (draft.receiptFile) {
    const chooser = page.waitForEvent("filechooser")
    await dialog.getByRole("button", { name: "Attach", exact: true }).click()
    await (await chooser).setFiles(draft.receiptFile)
    await expect(dialog.getByRole("button", { name: "Replace" })).toBeVisible()
  }
  if (draft.repeat) {
    await dialog.getByLabel("Repeats").selectOption({ label: draft.repeat })
  }
}

export const saveExpense = async (
  page: Page,
  expectedToast: string,
  dialogName = "Add expense"
) => {
  await page
    .getByRole("dialog", { name: dialogName })
    .getByRole("button", { name: "Save", exact: true })
    .click()
  await expectToast(page, expectedToast)
}

export const addExpenseInGroup = async (
  page: Page,
  groupName: string,
  draft: ExpenseDraft,
  expectedToast = "Added"
) => {
  await openEditorInGroup(page, groupName)
  await fillExpense(page, draft)
  await saveExpense(page, expectedToast)
}

export const openExpenseDetail = async (page: Page, description: string) => {
  await page
    .getByRole("link", { name: new RegExp(description) })
    .first()
    .click()
  const detail = page.getByRole("dialog", { name: description })
  await expect(detail).toBeVisible()
  return detail
}
