import { expect, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import { createTestUser, devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const friendRow = (page: import("@playwright/test").Page, name: string) =>
  page
    .getByRole("listitem")
    .filter({ hasText: name })
    .filter({ has: page.getByRole("link") })

test.describe("friends", () => {
  test("lists every friend with their balances and explains one of them", async ({
    page,
  }) => {
    await openApp(page, "/app/friends")

    await expect(
      page.getByRole("heading", { level: 1, name: "Friends" })
    ).toBeVisible()
    const alex = friendRow(page, "Alex Chen")
    await expect(alex).toContainText("you are owed")
    await expect(alex).toContainText("CA$200.00")
    await expect(alex).toContainText("€127.73")
    await expect(alex).toContainText("you owe")
    await expect(alex).toContainText("$780.31")
    await expect(friendRow(page, "Grandma")).toContainText("Settled up")
    const owesYouSection = page.locator("section").filter({
      has: page.getByRole("heading", { level: 2, name: "Owes you" }),
    })
    await expect(owesYouSection).toBeVisible()
    await expect(
      owesYouSection.getByRole("link", { name: /Alex Chen/ })
    ).toBeVisible()
    await expect(
      page.getByRole("heading", { level: 2, name: "You owe" })
    ).toHaveCount(0)
    await expect(friendRow(page, "Alex Chen")).toHaveCount(1)
    const settledSection = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { level: 2, name: "Settled" }) })
    await expect(settledSection).toBeVisible()
    await expect(
      settledSection.getByRole("link", { name: /Grandma/ })
    ).toBeVisible()

    await alex.getByRole("link", { name: /Alex Chen/ }).click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Alex Chen" })
    ).toBeVisible()
    await expect(page.getByText(/Alex owes you CA\$200\.00/)).toBeVisible()
    await expect(page.getByText(/you owe Alex \$780\.31/)).toBeVisible()
    await expect(page.getByText("Maple Street: you owe $780.31")).toBeVisible()
    await expect(page.getByText("Direct: owes you CA$200.00")).toBeVisible()
    await expect(
      page.getByRole("link", { name: /You paid Alex Chen \$120\.00/ })
    ).toBeVisible()
  })

  test("adds an existing member as a friend by email", async ({ page }) => {
    const stamp = Date.now()
    const name = `Mia Member ${stamp}`
    const email = `friend-member-${stamp}@example.com`
    await createTestUser(email, name)

    await openApp(page, "/app/friends")
    await page.getByRole("button", { name: "Add friend" }).click()
    const dialog = page.getByRole("dialog", { name: "Add a friend" })
    await dialog.getByLabel("Name").fill(name)
    await dialog.getByLabel("Email (optional)").fill(email)
    await dialog.getByRole("button", { name: "Add friend" }).click()

    await expectToast(
      page,
      `${name} is on your list. Add an expense with them, or share an invite so they can sign in.`
    )
    await expect(friendRow(page, email)).toContainText(email)
    await expect(friendRow(page, email)).toContainText("Settled up")
    const friends = await devApi.friends()
    expect(friends.some((friend) => friend.email === email)).toBe(true)
  })

  test("adds a name-only friend as a placeholder", async ({ page }) => {
    await openApp(page, "/app/friends")
    await page.getByRole("button", { name: "Add friend" }).click()
    const dialog = page.getByRole("dialog", { name: "Add a friend" })
    await dialog.getByLabel("Name").fill("Zoe Quinn")
    await dialog.getByRole("button", { name: "Add friend" }).click()

    await expectToast(
      page,
      "Zoe Quinn is on your list. Add an expense with them, or share an invite so they can sign in."
    )
    const row = friendRow(page, "Zoe Quinn")
    await expect(row).toContainText("Not signed up yet")
    await expect(row).toContainText("Settled up")
    const friends = await devApi.friends()
    expect(
      friends.find((friend) => friend.name === "Zoe Quinn")?.is_placeholder
    ).toBe(true)
  })

  test("asks before closing a changed add friend dialog", async ({ page }) => {
    await openApp(page, "/app/friends")
    await page.getByRole("button", { name: "Add friend" }).click()
    const dialog = page.getByRole("dialog", { name: "Add a friend" })
    await dialog.getByLabel("Name").fill("Unsubmitted friend")

    const discardPrompt = page.getByRole("alertdialog", {
      name: "Discard this friend?",
    })
    const discardOverlay = page.locator('[data-slot="alert-dialog-overlay"]')

    await page.setViewportSize({ height: 800, width: 1280 })
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(discardPrompt).toBeVisible()
    await expect(discardPrompt).toHaveCSS("opacity", "1")
    await expect(discardOverlay).toBeVisible()
    await expect(discardOverlay).toHaveCSS("opacity", "1")
    await discardPrompt.getByRole("button", { name: "Keep editing" }).click()
    await expect(dialog).toBeVisible()

    await page.setViewportSize({ height: 844, width: 390 })
    await dialog.getByRole("button", { name: "Cancel" }).click()
    await expect(discardPrompt).toBeVisible()
    await expect(discardPrompt).toHaveCSS("opacity", "1")
    await expect(discardOverlay).toBeVisible()
    await expect(discardOverlay).toHaveCSS("opacity", "1")
    await discardPrompt.getByRole("button", { name: "Discard" }).click()
    await expect(dialog).toHaveCount(0)
    await expect(friendRow(page, "Unsubmitted friend")).toHaveCount(0)
  })

  test("removes a settled friend", async ({ page }) => {
    await openApp(page, "/app/friends")
    await friendRow(page, "Grandma")
      .getByRole("link", { name: /Grandma/ })
      .click()
    await expect(
      page.getByRole("button", { name: /Remind Grandma about/ })
    ).toHaveCount(0)
    await page.getByRole("button", { name: "More actions" }).click()
    await expect(page.getByRole("menuitem", { name: "Remind" })).toHaveCount(0)
    await page.getByRole("menuitem", { name: "Remove friend" }).click()

    const confirm = page.getByRole("alertdialog", {
      name: "Remove Grandma?",
    })
    await confirm.getByRole("button", { name: "Remove friend" }).click()

    await expectToast(page, "Removed Grandma.")
    await expect(page).toHaveURL(/\/app\/friends$/)
    await expect(friendRow(page, "Grandma")).toHaveCount(0)
    const friends = await devApi.friends()
    expect(friends.some((friend) => friend.name === "Grandma")).toBe(false)
  })

  test("sends a reminder about an outstanding balance", async ({ page }) => {
    await openApp(page, "/app/friends")
    await friendRow(page, "Sam Rivera")
      .getByRole("link", { name: /Sam Rivera/ })
      .click()
    await page.getByRole("button", { name: /Remind Sam about/ }).click()

    await expectToast(page, "Reminder sent to Sam Rivera.")
  })

  test("edits a placeholder's name and email", async ({ page }) => {
    await openApp(page, "/app/friends")
    await friendRow(page, "Priya Nair")
      .getByRole("link", { name: /Priya Nair/ })
      .click()
    await page.getByRole("button", { name: "More actions" }).click()
    await page.getByRole("menuitem", { name: "Edit details" }).click()

    const dialog = page.getByRole("dialog", { name: "Edit details" })
    await dialog.getByLabel("Name").fill("Priya N.")
    await dialog.getByLabel("Email", { exact: true }).fill("priya@example.com")
    await dialog.getByRole("button", { name: "Save details" }).click()

    await expectToast(page, "Details updated.")
    await expect(
      page.getByRole("heading", { level: 1, name: "Priya N." })
    ).toBeVisible()
    const friends = await devApi.friends()
    expect(
      friends.find((friend) => friend.email === "priya@example.com")?.name
    ).toBe("Priya N.")
  })
})
