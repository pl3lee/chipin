import { expect, type Locator, type Page, test } from "@playwright/test"

import { openApp } from "./support/app"
import { openEditorInGroup } from "./support/expense"
import { type ApiPerson, apiJson, resetSeed, signInAs } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const jsonInit = (body: unknown): RequestInit => ({
  body: JSON.stringify(body),
  headers: { "Content-Type": "application/json" },
  method: "POST",
})

// shareGroupWithDev creates a group with the dev person and one expense the dev
// person paid, so the other member owes the dev person money.
const shareExpenseWithDev = async (personID: string) => {
  const group = await apiJson<{ id: string }>(
    "/v1/groups",
    jsonInit({
      default_currency: "USD",
      kind: "trip",
      members: [{ person_id: personID }],
      name: "Going away",
    })
  )
  const dev = await apiJson<{ id: string }>("/v1/me")

  await apiJson(
    "/v1/expenses",
    jsonInit({
      category: "groceries",
      currency: "USD",
      date: "2026-11-20",
      description: "Shared groceries",
      group_id: group.id,
      payers: [{ paid_minor: 4000, person_id: dev.id }],
      split: {
        method: "equal",
        participants: [{ person_id: dev.id }, { person_id: personID }],
      },
      total_minor: 4000,
    })
  )

  return group.id
}

// confirmDeleteAccount types DELETE in the open dialog and submits it.
const confirmDeleteAccount = async (dialog: Locator, page: Page) => {
  const submit = dialog.getByRole("button", { name: "Delete account" })
  const confirmField = dialog.getByLabel("Type DELETE to confirm")
  await confirmField.fill("delete")
  await expect(submit).toBeDisabled()
  await confirmField.fill("DELETE")
  await expect(submit).toBeEnabled()
  await submit.click()

  await expect(page).toHaveURL(/\/account-deleted$/)
}

// deleteAccountFromSettings walks the Settings card and the dialog that delete
// the signed-in person's account, and waits for the confirmation page.
const deleteAccountFromSettings = async (page: Page) => {
  await openApp(page, "/app/settings")
  await page.getByRole("button", { name: "Delete account" }).click()

  const dialog = page.getByRole("dialog", { name: "Delete account?" })
  await expect(dialog).toBeVisible()
  await confirmDeleteAccount(dialog, page)
}

const friendBalance = async (personID: string) => {
  const balances = await apiJson<{
    friends: {
      balances: { amount_minor: number; currency: string }[]
      person: ApiPerson
    }[]
  }>("/v1/balances")

  return balances.friends.find((row) => row.person.id === personID)
}

test("deletes a second person's account and keeps the balance they share", async ({
  browser,
  page,
}) => {
  const leaving = await signInAs(browser, "leaving@example.com", "Leaving User")
  await shareExpenseWithDev(leaving.person.id)

  const before = await friendBalance(leaving.person.id)
  expect(before?.balances).toEqual([{ amount_minor: 2000, currency: "USD" }])

  await page.goto(`/app/friends/${leaving.person.id}`)
  await expect(
    page.getByRole("heading", { level: 1, name: "Leaving User" })
  ).toBeVisible()
  await expect(page.getByText("Leaving owes you $20.00")).toBeVisible()

  await leaving.page.goto("/app/settings")
  await leaving.page.getByRole("button", { name: "Delete account" }).click()
  const dialog = leaving.page.getByRole("dialog", {
    name: "Delete account?",
  })
  await expect(
    dialog.getByText("You stay in shared groups as Deleted user", {
      exact: false,
    })
  ).toBeVisible()
  await confirmDeleteAccount(dialog, leaving.page)
  await expect(
    leaving.page.getByRole("heading", {
      level: 1,
      name: "Your account was deleted.",
    })
  ).toBeVisible()
  await expect(
    leaving.page.getByText("you are signed out on every device", {
      exact: false,
    })
  ).toBeVisible()

  const after = await friendBalance(leaving.person.id)
  expect(after?.balances).toEqual(before?.balances)
  expect(after?.person.name).toBe("Deleted user")
  expect(after?.person.is_deleted).toBe(true)

  await page.goto("/app")
  await expect(page.getByText("Deleted user").first()).toBeVisible()

  await page.goto(`/app/friends/${leaving.person.id}`)
  await expect(
    page.getByRole("heading", { level: 1, name: "Deleted user" })
  ).toBeVisible()
  await expect(page.getByText("Deleted user owes you $20.00")).toBeVisible()
  await expect(
    page.getByText("This person deleted their account.", { exact: false })
  ).toBeVisible()

  await leaving.context.close()
})

test("a new expense leaves the deleted person out", async ({
  browser,
  page,
}) => {
  const leaving = await signInAs(
    browser,
    "left-out@example.com",
    "Leaving User"
  )
  await shareExpenseWithDev(leaving.person.id)
  await deleteAccountFromSettings(leaving.page)
  await leaving.context.close()

  const dialog = await openEditorInGroup(page, "Going away")
  // Two members, one of them deleted: the new expense starts with one person.
  await expect(dialog.getByText("Going away · 1 person")).toBeVisible()
  await expect(dialog.getByText("Deleted user")).toHaveCount(0)
})

test("shows the public deletion request page", async ({ page }) => {
  await page.goto("/delete-account")

  await expect(
    page.getByRole("heading", { level: 1, name: "Delete your account" })
  ).toBeVisible()
  await expect(page.getByText("In the app", { exact: true })).toBeVisible()
  await expect(
    page.getByText("What is deleted and what stays", { exact: true })
  ).toBeVisible()
  await expect(
    page.getByRole("link", { name: "support@getchipin.app" })
  ).toBeVisible()
})

test("editing a direct expense still shows the deleted person", async ({
  browser,
  page,
}) => {
  const leaving = await signInAs(browser, "direct@example.com", "Leaving User")
  const dev = await apiJson<{ id: string }>("/v1/me")
  const expense = await apiJson<{ id: string }>(
    "/v1/expenses",
    jsonInit({
      category: "dining",
      currency: "USD",
      date: "2026-11-20",
      description: "Direct dinner",
      payers: [{ paid_minor: 4000, person_id: dev.id }],
      split: {
        method: "equal",
        participants: [{ person_id: dev.id }, { person_id: leaving.person.id }],
      },
      total_minor: 4000,
    })
  )

  await deleteAccountFromSettings(leaving.page)
  await leaving.context.close()

  await page.goto(`/app?expense=${expense.id}`)
  const detail = page.getByRole("dialog", { name: "Direct dinner" })
  await expect(detail).toBeVisible()
  await detail.getByRole("button", { name: "More actions" }).click()
  await page.getByRole("menuitem", { name: "Edit" }).click()

  const editor = page.getByRole("dialog", { name: "Edit expense" })
  await expect(editor).toBeVisible()
  await expect(editor.getByText("Deleted user").first()).toBeVisible()
})
