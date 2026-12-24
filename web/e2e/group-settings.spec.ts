import { expect, test } from "@playwright/test"

import { expectToast, groupPath, openApp, seededGroup } from "./support/app"
import {
  apiJson,
  devApi,
  e2eFetch,
  resetSeed,
  signInAs,
} from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const openSettings = async (
  page: import("@playwright/test").Page,
  group: string
) => {
  await openApp(page, `${await groupPath(group)}/settings`)
  await expect(
    page.getByRole("heading", { level: 1, name: "Settings" })
  ).toBeVisible()
}

test.describe("group settings", () => {
  test("renames the group and changes its kind", async ({ page }) => {
    await openSettings(page, "Sunday suppers")
    await page.getByLabel("Name").fill("Sunday suppers E2E")
    await page.getByRole("button", { name: "Couple" }).click()
    await page.getByRole("combobox", { name: "Default currency" }).click()
    await page.getByRole("option", { name: /EUR/ }).click()
    await page
      .getByRole("region", { name: "Group details" })
      .getByRole("button", { name: "Save changes" })
      .click()

    await expectToast(page, "Group updated.")
    const groups = await devApi.groups()
    const updated = groups.find((group) => group.name === "Sunday suppers E2E")
    expect(updated?.kind).toBe("couple")
    expect(updated?.default_currency).toBe("EUR")

    await apiJson(`/v1/groups/${updated?.id}`, {
      body: JSON.stringify({
        default_currency: "USD",
        kind: "other",
        name: "Sunday suppers",
      }),
      headers: { "Content-Type": "application/json" },
      method: "PATCH",
    })
  })

  test("toggles debt simplification and saves default weights", async ({
    page,
  }) => {
    await openSettings(page, "Sunday suppers")
    const simplify = page.getByRole("switch", { name: "Simplify debts" })
    await expect(simplify).toBeChecked()
    const preview = page.getByRole("dialog", {
      name: "Suggested payments after this change",
    })
    await simplify.click()
    await expect(preview).toBeVisible()
    await preview.getByRole("button", { name: "Cancel" }).click()
    await expect(simplify).toBeChecked()

    await simplify.click()
    await preview.getByRole("button", { name: "Keep every pair" }).click()
    await expectToast(page, "Debts now follow each expense.")
    await expect(simplify).not.toBeChecked()
    await simplify.click()
    await preview.getByRole("button", { name: "Simplify debts" }).click()
    await expectToast(page, "Debts are now simplified.")
    await expect(simplify).toBeChecked()

    await page.getByRole("button", { name: "Weighted" }).click()
    await page
      .getByRole("textbox", { name: "Default weight for You" })
      .fill("2")
    const saveSplit = page
      .getByRole("region", { name: "Default split" })
      .getByRole("button", { name: "Save changes" })
    await saveSplit.click()
    await expectToast(page, "Default split weights saved.")

    await page.getByRole("button", { name: "Equal" }).click()
    await saveSplit.click()
    await expectToast(page, "Default split is equal.")
  })

  test("adds a member and removes them again", async ({ page }) => {
    await openSettings(page, "Maple Street")
    const search = page.getByPlaceholder("Search people or add by name")
    await search.fill("Grandma")
    await page
      .getByRole("button", { name: /^Grandma Grandma Placeholder$/ })
      .click()

    await expectToast(page, "Grandma added to the group.")
    await expect(page.getByText("Grandma").first()).toBeVisible()

    await page.getByRole("button", { name: "Remove Grandma" }).click()
    const confirm = page.getByRole("alertdialog", { name: "Remove Grandma?" })
    await confirm.getByRole("button", { name: "Remove member" }).click()
    await expectToast(page, "Grandma removed from the group.")

    const groups = await devApi.groups()
    const maple = groups.find((group) => group.name === "Maple Street")
    expect(maple?.members.some((member) => member.name === "Grandma")).toBe(
      false
    )
  })

  test("copies and rotates the invite link", async ({ page }) => {
    // WebKit has no clipboard-write permission, and the copy button only needs
    // to hand the link to the clipboard API.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text: string) => {
            Reflect.set(window, "__copied", text)
          },
        },
      })
    })
    await openSettings(page, "Maple Street")
    const invite = page.getByRole("textbox", { name: "Invite link" })
    await expect(invite).toHaveValue(/^https?:\/\/.+\/join\//)
    const before = await invite.inputValue()

    await page.getByRole("button", { name: "Copy", exact: true }).click()
    await expectToast(page, "Invite link copied.")
    await expect
      .poll(
        async () => await page.evaluate(() => Reflect.get(window, "__copied"))
      )
      .toBe(before)

    await page.getByRole("button", { name: "Rotate" }).click()
    await page
      .getByRole("alertdialog", { name: "Rotate the invite link?" })
      .getByRole("button", { name: "Rotate link" })
      .click()
    await expectToast(
      page,
      "Invite link rotated. The old link no longer works."
    )
    await expect(invite).not.toHaveValue(before)

    const oldToken = before.split("/join/")[1] ?? ""
    const response = await e2eFetch(`/v1/invites/${oldToken}`)
    expect(response.status).toBe(404)
  })

  test("leaves a group from its settings", async ({ browser }) => {
    const group = await seededGroup("Lisbon trip")
    const kai = await signInAs(browser, "kai-leave@example.com", "Kai Leave")
    await apiJson(`/v1/groups/${group.id}/members`, {
      body: JSON.stringify({ person_id: kai.person.id }),
      headers: { "Content-Type": "application/json" },
      method: "POST",
    })

    await kai.page.goto(`/app/groups/${group.id}/settings`)
    await kai.page.getByRole("button", { name: "Leave group" }).click()
    await kai.page
      .getByRole("alertdialog", { name: "Leave Lisbon trip?" })
      .getByRole("button", { name: "Leave group" })
      .click()

    await expectToast(kai.page, "You left Lisbon trip.")
    const groups = await devApi.groups()
    const lisbon = groups.find((candidate) => candidate.id === group.id)
    expect(lisbon?.members.some((member) => member.id === kai.person.id)).toBe(
      false
    )
    await kai.context.close()
  })
})
