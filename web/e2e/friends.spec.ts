import { expect, type Page, test } from "@playwright/test"

import { expectToast, openApp } from "./support/app"
import { todayIso } from "./support/dates"
import { apiJson, createTestUser, devApi, resetSeed } from "./support/harness"

test.beforeAll(async () => {
  await resetSeed()
})

const friendRow = (page: Page, name: string) =>
  page
    .getByRole("listitem")
    .filter({ hasText: name })
    .filter({ has: page.getByRole("link") })

const section = (page: Page, name: string) =>
  page.locator("section").filter({
    has: page.getByRole("heading", { level: 2, name }),
  })

test.describe("friends", () => {
  test("lists every friend with their balances and explains one of them", async ({
    page,
  }) => {
    await openApp(page, "/app/friends")

    await expect(
      page.getByRole("heading", { level: 1, name: "Friends" })
    ).toBeVisible()
    await expect(
      page.getByText("Estimated in USD · Rates dated 15 Jan 2026")
    ).toBeVisible()
    const alex = friendRow(page, "Alex Chen")
    await expect(alex).toContainText("You are owed")
    await expect(alex).toContainText("CA$200.00")
    await expect(alex).toContainText("€127.73")
    await expect(alex).toContainText("You owe")
    await expect(alex).toContainText("$780.31")
    await expect(alex).toContainText("Estimated net")
    await expect(alex).toContainText("$460.65")
    await expect(friendRow(page, "Grandma")).toContainText("Settled up")
    const theyOweSection = section(page, "They owe you")
    await expect(theyOweSection).toBeVisible()
    await expect(
      theyOweSection.getByRole("link", { name: /Priya Nair/ })
    ).toBeVisible()
    await expect(
      theyOweSection.getByRole("link", { name: /Alex Chen/ })
    ).toHaveCount(0)
    const mixedSection = section(page, "Mixed balances")
    await expect(mixedSection).toBeVisible()
    await expect(
      mixedSection.getByRole("link", { name: /Alex Chen/ })
    ).toBeVisible()
    await expect(
      page.getByRole("heading", { level: 2, name: "You owe" })
    ).toHaveCount(0)
    await expect(friendRow(page, "Alex Chen")).toHaveCount(1)
    const settledSection = section(page, "Settled")
    await expect(settledSection).toBeVisible()
    await expect(
      settledSection.getByRole("link", { name: /Grandma/ })
    ).toBeVisible()

    await alex.getByRole("link", { name: /Alex Chen/ }).click()
    await expect(
      page.getByRole("heading", { level: 1, name: "Alex Chen" })
    ).toBeVisible()
    await expect(page.getByText(/Alex owes you CA\$200\.00/)).toBeVisible()
    await expect(page.getByText(/You owe Alex \$780\.31/)).toBeVisible()
    await expect(page.getByText("Maple Street: you owe $780.31")).toBeVisible()
    await expect(page.getByText("Direct: owes you CA$200.00")).toBeVisible()
    await expect(
      page.getByRole("link", { name: /You paid Alex Chen.*\$120\.00/ })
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
    await dialog.getByRole("button", { name: "Add a friend" }).click()

    await expectToast(
      page,
      `${name} is on your list. Add an expense with them, or share an invite so they can sign in.`
    )
    const row = friendRow(page, name)
    await expect(row).toContainText("Settled up")
    const emailText = row.getByText(email)
    await expect(emailText).toBeHidden()
    const showEmail = row.getByRole("button", {
      name: `Show email for ${name}`,
    })
    await expect(showEmail).toBeVisible()
    await expect(showEmail).toHaveAttribute("aria-expanded", "false")
    await showEmail.click()
    await expect(emailText).toBeVisible()
    const hideEmail = row.getByRole("button", {
      name: `Hide email for ${name}`,
    })
    await expect(hideEmail).toHaveAttribute("aria-expanded", "true")
    await hideEmail.click()
    await expect(emailText).toBeHidden()
    await expect(
      row.getByRole("button", { name: `Show email for ${name}` })
    ).toHaveAttribute("aria-expanded", "false")
    const friends = await devApi.friends()
    expect(friends.some((friend) => friend.email === email)).toBe(true)
  })

  test("adds a name-only friend as a placeholder", async ({ page }) => {
    await openApp(page, "/app/friends")
    await page.getByRole("button", { name: "Add friend" }).click()
    const dialog = page.getByRole("dialog", { name: "Add a friend" })
    await dialog.getByLabel("Name").fill("Zoe Quinn")
    await dialog.getByRole("button", { name: "Add a friend" }).click()

    await expectToast(
      page,
      "Zoe Quinn is on your list. Add an expense with them, or share an invite so they can sign in."
    )
    const row = friendRow(page, "Zoe Quinn")
    await expect(
      row.getByRole("link", { name: /Zoe Quinn, not signed up yet/ })
    ).toBeVisible()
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

  test("offers Add expense beside Settle up, not in More actions", async ({
    page,
  }) => {
    await openApp(page, "/app/friends")
    await friendRow(page, "Sam Rivera")
      .getByRole("link", { name: /Sam Rivera/ })
      .click()
    const header = page.locator("header").filter({
      has: page.getByRole("button", { name: "Settle up" }),
    })
    await header.getByRole("button", { name: "Add expense" }).click()
    await expect(
      page.getByRole("dialog", { name: "Add expense" })
    ).toBeVisible()
    await page.keyboard.press("Escape")
    await page.getByRole("button", { name: "More actions" }).click()
    await expect(
      page.getByRole("menuitem", { name: /Add expense/ })
    ).toHaveCount(0)
  })

  test("links to every expense with a friend who has more than one page", async ({
    page,
  }) => {
    const me = await devApi.me()
    const sam = (await devApi.friends()).find(
      (friend) => friend.name === "Sam Rivera"
    )
    if (!sam) {
      throw new Error("the seed has no friend named Sam Rivera")
    }
    for (let index = 0; index < 51; index += 1) {
      await apiJson("/v1/expenses", {
        body: JSON.stringify({
          category: "dining",
          currency: "USD",
          date: todayIso(),
          description: `E2E see-all coffee ${index}`,
          payers: [{ paid_minor: 100, person_id: me.id }],
          split: {
            method: "equal",
            participants: [{ person_id: me.id }, { person_id: sam.id }],
          },
          total_minor: 100,
        }),
        headers: { "Content-Type": "application/json" },
        method: "POST",
      })
    }
    await openApp(page, `/app/friends/${sam.id}`)
    await page.getByRole("link", { name: "See all expenses" }).click()
    await expect(page).toHaveURL(/\/app\/expenses\?person=/)
    await expect(
      page.getByRole("heading", { level: 1, name: "All expenses" })
    ).toBeVisible()
    await expect(page.getByText("with Sam Rivera")).toBeVisible()
  })
})
