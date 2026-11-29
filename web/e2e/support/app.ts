import { expect, type Page } from "@playwright/test"

import { type ApiExpense, type ApiGroup, devApi, type E2EUser } from "./harness"

export const isMobileViewport = (page: Page) =>
  (page.viewportSize()?.width ?? 1440) < 1024

export const openApp = async (page: Page, path = "/app") => {
  await page.goto(path)
  await expect(page.getByRole("button", { name: /^Account:/ })).toBeVisible()
  await page.waitForLoadState("networkidle")
}

export const notifications = (page: Page) =>
  page.getByRole("region", { name: /Notifications/ })

export const expectToast = async (page: Page, text: string | RegExp) => {
  await expect(notifications(page).getByText(text).first()).toBeVisible()
}

export const clickToastAction = async (
  page: Page,
  name: string | RegExp = "Undo"
) => {
  await notifications(page).getByRole("button", { name }).click()
}

export const seededGroup = async (name: string): Promise<ApiGroup> => {
  const groups = await devApi.groups()
  const group = groups.find((candidate) => candidate.name === name)
  if (!group) {
    throw new Error(`the seed has no group named "${name}"`)
  }
  return group
}

export const groupPath = async (name: string) => {
  const group = await seededGroup(name)
  return `/app/groups/${group.id}`
}

export const seededExpense = async (
  description: string
): Promise<ApiExpense> => {
  const expenses = await devApi.expenses(
    `?q=${encodeURIComponent(description)}`
  )
  const expense = expenses.find(
    (candidate) => candidate.description === description
  )
  if (!expense) {
    throw new Error(`the seed has no expense named "${description}"`)
  }
  return expense
}

export const currentExpenseId = (page: Page) => {
  const url = new URL(page.url())
  return url.searchParams.get("expense") ?? ""
}

export const openExpenseFromList = async (page: Page, description: string) => {
  const expense = await seededExpense(description)
  await page
    .getByRole("link", { name: new RegExp(description) })
    .first()
    .click()
  await expect(page.getByRole("dialog", { name: description })).toBeVisible()
  return expense
}

export const closeDialog = async (page: Page) => {
  await page.getByRole("button", { name: "Close" }).first().click()
}

export const signInSecondUser = async (user: E2EUser, path: string) => {
  await user.page.goto(path)
  await expect(
    user.page.getByRole("button", { name: /^Account:/ })
  ).toBeVisible()
  await user.page.waitForLoadState("networkidle")
}
